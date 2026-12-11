import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { corsHeaders } from "../_shared/cors.ts";
import { dispatchBookingPushEvent } from "../_shared/webpush.ts";

function haversineKm(
  pos1: { lat: number; lng: number },
  pos2: { lat: number; lng: number }
): number {
  const R = 6371;
  const dLat = ((pos2.lat - pos1.lat) * Math.PI) / 180;
  const dLon = ((pos2.lng - pos1.lng) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.sin(dLon / 2) ** 2 *
    Math.cos((pos1.lat * Math.PI) / 180) *
    Math.cos((pos2.lat * Math.PI) / 180);
  return R * (2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

function getSaoPauloDateKey(date: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const year = parts.find((p) => p.type === "year")?.value ?? "1970";
  const month = parts.find((p) => p.type === "month")?.value ?? "01";
  const day = parts.find((p) => p.type === "day")?.value ?? "01";
  return `${year}-${month}-${day}`;
}

function computeMaxDateKey(todayKey: string, maxAdvanceDays: number): string {
  const anchor = new Date(`${todayKey}T12:00:00Z`);
  anchor.setUTCDate(anchor.getUTCDate() + (maxAdvanceDays - 1));
  return anchor.toISOString().slice(0, 10);
}

function getSaoPauloMinutesOfDay(date: Date): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Sao_Paulo",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(date);
  const rawHour = Number(parts.find((p) => p.type === "hour")?.value ?? "0");
  const minute = Number(parts.find((p) => p.type === "minute")?.value ?? "0");
  return (rawHour % 24) * 60 + minute;
}

function parseTimeToMinutes(timeStr: string | null | undefined, fallback = 0, isCloseTime = false): number {
  if (!timeStr) return fallback;
  const clean = String(timeStr).slice(0, 5);
  if (isCloseTime && clean === "00:00") return 24 * 60;
  const [h, m] = clean.split(":").map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return fallback;
  return h * 60 + m;
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    const payload = await req.json();
    const {
      tenant_id,
      service_id,
      additional_service_ids,
      professional_id,
      customer,
      scheduled_at,
      booking_mode,
      payment_scope,
      payment_method,
      client_address,
      client_lat,
      client_lng,
      customer_notes,
      idempotency_key,
    } = payload;

    if (!tenant_id || !service_id || !customer || !scheduled_at || !booking_mode) {
      throw new Error("Missing required booking fields.");
    }

    const cleanIdempotencyKey =
      typeof idempotency_key === "string" && idempotency_key.trim().length > 0
        ? idempotency_key.trim().slice(0, 120)
        : null;

    if (cleanIdempotencyKey) {
      const { data: existingIdempotent } = await supabase
        .from("bookings")
        .select("id, order_number, amount_total, amount_paid, duration_minutes, buffer_minutes, status")
        .eq("tenant_id", tenant_id)
        .eq("idempotency_key", cleanIdempotencyKey)
        .not("status", "in", "(canceled,no_show)")
        .maybeSingle();

      if (existingIdempotent) {
        return new Response(
          JSON.stringify({
            success: true,
            deduplicated: true,
            booking: existingIdempotent,
          }),
          {
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          }
        );
      }
    }

    const scheduledDate = new Date(scheduled_at);
    if (Number.isNaN(scheduledDate.getTime())) {
      throw new Error("Data ou horário de agendamento inválido.");
    }
    if (scheduledDate.getTime() < Date.now() - 5 * 60 * 1000) {
      throw new Error("Não é possível agendar em um horário que já passou.");
    }

    const { data: tenant, error: tErr } = await supabase
      .from("tenants")
      .select("id, status, trial_ends_at")
      .eq("id", tenant_id)
      .single();

    if (tErr || !tenant) throw new Error("Invalid tenant.");
    if (tenant.status !== "active" && tenant.status !== "trial") {
      throw new Error("Tenant is not active.");
    }
    if (tenant.status === "trial" && tenant.trial_ends_at && new Date(tenant.trial_ends_at) < new Date()) {
      throw new Error("Período de avaliação encerrado. O estabelecimento está temporariamente indisponível para agendamentos.");
    }

    // Fetch tenant_settings & stripe_connect_accounts for horizon, coordinates, deposit_percentage, feature flag & payment policy
    const [{ data: tenantSettings }, { data: connectAccount }] = await Promise.all([
      supabase
        .from("tenant_settings")
        .select("latitude, longitude, deposit_percentage, max_advance_days, payment_methods, booking_payment_mode, accept_local_payment, accept_online_payment, allow_multiple_services")
        .eq("tenant_id", tenant_id)
        .maybeSingle(),
      supabase
        .from("stripe_connect_accounts")
        .select("charges_enabled")
        .eq("tenant_id", tenant_id)
        .maybeSingle(),
    ]);

    const isOnlineGatewayReady = Boolean(connectAccount?.charges_enabled);
    const pm = (tenantSettings?.payment_methods as any) || null;
    let allowLocal = true;
    let allowPartial = false;
    let allowFull = false;

    if (isOnlineGatewayReady) {
      if (pm && (pm.pay_local !== undefined || pm.partial_50 !== undefined || pm.full_100 !== undefined)) {
        allowLocal = pm.pay_local === true;
        allowPartial = pm.partial_50 === true;
        allowFull = pm.full_100 === true;
      } else {
        const legacyMode = tenantSettings?.booking_payment_mode || "local";
        if (legacyMode === "deposit") {
          allowLocal = false;
          allowPartial = true;
          allowFull = false;
        } else if (legacyMode === "full") {
          allowLocal = false;
          allowPartial = false;
          allowFull = true;
        } else if (legacyMode === "client_choice") {
          allowLocal = tenantSettings?.accept_local_payment !== false;
          allowPartial = true;
          allowFull = true;
        } else {
          allowLocal = true;
          allowPartial = false;
          allowFull = false;
        }
      }
      if (!allowLocal && !allowPartial && !allowFull) {
        allowLocal = true;
      }
    } else {
      allowLocal = true;
      allowPartial = false;
      allowFull = false;
    }

    const requestedScope = payment_scope === "full" ? "full" : payment_scope === "partial" ? "partial" : "local";
    if ((requestedScope === "local" || payment_method === "cash") && !allowLocal) {
      throw new Error(
        "Este estabelecimento exige pagamento online (sinal ou valor integral) para confirmar o agendamento."
      );
    }
    if (requestedScope === "partial" && !allowPartial) {
      throw new Error(
        "A opção de pagamento de sinal não está habilitada para este estabelecimento."
      );
    }
    if (requestedScope === "full" && !allowFull) {
      throw new Error(
        "A opção de pagamento integral online não está habilitada para este estabelecimento."
      );
    }

    // Antecedência Máxima de Agendamento ("contando com hoje"; null = Sem limite; sem registro = 30)
    const effectiveMaxAdvanceDays: number | null = tenantSettings
      ? tenantSettings.max_advance_days
      : 30;

    if (effectiveMaxAdvanceDays !== null && effectiveMaxAdvanceDays >= 1) {
      const todayKey = getSaoPauloDateKey(new Date());
      const maxDateKey = computeMaxDateKey(todayKey, effectiveMaxAdvanceDays);
      const targetDateKey = getSaoPauloDateKey(scheduledDate);

      if (targetDateKey > maxDateKey) {
        const maxDateBR = maxDateKey.split("-").reverse().join("/");
        throw new Error(
          `Data fora da antecedência máxima permitida (${effectiveMaxAdvanceDays} ${effectiveMaxAdvanceDays === 1 ? "dia" : "dias"
          }, disponível até ${maxDateBR}).`
        );
      }
    }

    // ── Sanitização e validação dos serviços (principal + adicionais opcionais) ──
    const rawAdditionalIds: string[] = Array.isArray(additional_service_ids)
      ? Array.from(
        new Set(
          additional_service_ids
            .filter((id: any) => typeof id === "string" && id.trim().length > 0 && id.trim() !== String(service_id))
            .map((id: string) => id.trim())
        )
      )
      : [];

    if (rawAdditionalIds.length > 0) {
      if (tenantSettings?.allow_multiple_services !== true) {
        throw new Error("Este estabelecimento não permite múltiplos serviços no mesmo agendamento.");
      }
      if (rawAdditionalIds.length > 5) {
        throw new Error("É possível adicionar no máximo 5 serviços extras por agendamento.");
      }
    }

    const orderedServiceIds = [String(service_id), ...rawAdditionalIds];
    const { data: fetchedServices, error: sErr } = await supabase
      .from("services")
      .select("id, name, price, home_price_extra, active, duration_minutes, buffer_minutes, service_mode")
      .in("id", orderedServiceIds)
      .eq("tenant_id", tenant_id);

    if (sErr || !fetchedServices) throw new Error("Serviço inválido.");

    const serviceMap = new Map<string, any>();
    for (const s of fetchedServices) {
      serviceMap.set(s.id, s);
    }

    const orderedServices: any[] = [];
    for (const sid of orderedServiceIds) {
      const svc = serviceMap.get(sid);
      if (!svc) {
        throw new Error(
          sid === String(service_id)
            ? "Serviço selecionado não encontrado."
            : "Um dos serviços adicionais selecionados não está mais disponível."
        );
      }
      if (svc.active === false) {
        throw new Error(`O serviço "${svc.name}" não está ativo no momento.`);
      }
      if (booking_mode === "home" && svc.service_mode === "instore") {
        throw new Error(`O serviço "${svc.name}" está disponível apenas no estabelecimento.`);
      }
      orderedServices.push(svc);
    }

    const isMultiService = orderedServices.length > 1;

    // Duração consolidada sequencial (soma durações + buffers intermediários entre serviços; último buffer fica em buffer_minutes)
    const intermediateBufferMinutes = orderedServices
      .slice(0, -1)
      .reduce((sum, s) => sum + Number(s.buffer_minutes || 0), 0);
    const totalServiceDuration =
      orderedServices.reduce((sum, s) => sum + (Number(s.duration_minutes) || 30), 0) +
      intermediateBufferMinutes;
    const finalBufferMinutes = Number(orderedServices[orderedServices.length - 1]?.buffer_minutes || 0);
    const durationMinutesTotal = totalServiceDuration + finalBufferMinutes;

    const bookingStart = scheduledDate;
    const bookingEnd = new Date(bookingStart.getTime() + durationMinutesTotal * 60 * 1000);
    const bookingDateKey = getSaoPauloDateKey(bookingStart);
    const bookingWeekday = new Date(`${bookingDateKey}T12:00:00Z`).getUTCDay();
    const startMinOfDay = getSaoPauloMinutesOfDay(bookingStart);
    const endMinOfDay = startMinOfDay + durationMinutesTotal;

    // 0. Valida horário especial (prioridade total no período) ou jornada padrão do salão
    const { data: activeSpecialPeriods } = await supabase
      .from("special_business_hours")
      .select("id, name, start_date, end_date, days_config")
      .eq("tenant_id", tenant_id)
      .lte("start_date", bookingDateKey)
      .gte("end_date", bookingDateKey)
      .limit(1);

    let effectiveSalonOpenMin = 0;
    let effectiveSalonCloseMin = 24 * 60;
    let effectiveSalonLunchStart: number | null = null;
    let effectiveSalonLunchEnd: number | null = null;
    const hasActiveSpecialPeriod = Boolean(activeSpecialPeriods && activeSpecialPeriods.length > 0);

    if (hasActiveSpecialPeriod) {
      const sp = activeSpecialPeriods![0];
      const daysArr = Array.isArray(sp.days_config)
        ? sp.days_config
        : typeof sp.days_config === "string"
          ? JSON.parse(sp.days_config)
          : [];
      const dayCfg = daysArr.find((d: any) => Number(d.weekday) === bookingWeekday);
      if (!dayCfg || !dayCfg.is_open) {
        throw new Error("O estabelecimento não estará aberto nesta data conforme o horário especial configurado.");
      }
      effectiveSalonOpenMin = parseTimeToMinutes(dayCfg.open_time, 0, false);
      effectiveSalonCloseMin = parseTimeToMinutes(dayCfg.close_time, 24 * 60, true);
      if (startMinOfDay < effectiveSalonOpenMin || endMinOfDay > effectiveSalonCloseMin) {
        throw new Error(
          isMultiService
            ? "Essa combinação ultrapassa o horário de atendimento. Escolha outro horário ou remova o serviço adicional."
            : "O horário selecionado está fora do horário especial de funcionamento deste dia."
        );
      }
      if (dayCfg.lunch_start && dayCfg.lunch_end) {
        const lStart = parseTimeToMinutes(dayCfg.lunch_start, -1, false);
        const lEnd = parseTimeToMinutes(dayCfg.lunch_end, -1, false);
        if (lStart >= 0 && lEnd > lStart) {
          effectiveSalonLunchStart = lStart;
          effectiveSalonLunchEnd = lEnd;
          if (startMinOfDay < lEnd && endMinOfDay > lStart) {
            throw new Error(
              isMultiService
                ? "Essa combinação coincide com o intervalo de almoço. Escolha outro horário ou remova o serviço adicional."
                : "O horário selecionado coincide com o intervalo de almoço do horário especial."
            );
          }
        }
      }
    } else {
      const { data: stdDay } = await supabase
        .from("business_hours")
        .select("is_open, open_time, close_time, lunch_start, lunch_end")
        .eq("tenant_id", tenant_id)
        .eq("weekday", bookingWeekday)
        .maybeSingle();

      if (stdDay) {
        if (!stdDay.is_open) {
          throw new Error("O estabelecimento está fechado neste dia da semana.");
        }
        effectiveSalonOpenMin = parseTimeToMinutes(stdDay.open_time, 0, false);
        effectiveSalonCloseMin = parseTimeToMinutes(stdDay.close_time, 24 * 60, true);
        if (startMinOfDay < effectiveSalonOpenMin || endMinOfDay > effectiveSalonCloseMin) {
          throw new Error(
            isMultiService
              ? "Essa combinação ultrapassa o horário de atendimento. Escolha outro horário ou remova o serviço adicional."
              : "O horário selecionado está fora do expediente de funcionamento."
          );
        }
        if (stdDay.lunch_start && stdDay.lunch_end) {
          const lStart = parseTimeToMinutes(stdDay.lunch_start, -1, false);
          const lEnd = parseTimeToMinutes(stdDay.lunch_end, -1, false);
          if (lStart >= 0 && lEnd > lStart) {
            effectiveSalonLunchStart = lStart;
            effectiveSalonLunchEnd = lEnd;
            if (startMinOfDay < lEnd && endMinOfDay > lStart) {
              throw new Error(
                isMultiService
                  ? "Essa combinação coincide com o intervalo de almoço. Escolha outro horário ou remova o serviço adicional."
                  : "O horário selecionado coincide com o intervalo de almoço do estabelecimento."
              );
            }
          }
        }
      }
    }

    // ── Validar cliente & telefone ANTES de limpar rascunhos/checar colisão ──
    let customerId: string | null = null;
    let cleanPhone = (customer.phone || "").replace(/\D/g, "");
    const VALID_BR_DDDS = new Set([
      "11", "12", "13", "14", "15", "16", "17", "18", "19",
      "21", "22", "24", "27", "28",
      "31", "32", "33", "34", "35", "37", "38",
      "41", "42", "43", "44", "45", "46", "47", "48", "49",
      "51", "53", "54", "55",
      "61", "62", "63", "64", "65", "66", "67", "68", "69",
      "71", "73", "74", "75", "77", "79",
      "81", "82", "83", "84", "85", "86", "87", "88", "89",
      "91", "92", "93", "94", "95", "96", "97", "98", "99",
    ]);

    if (
      (cleanPhone.length === 12 || cleanPhone.length === 13) &&
      cleanPhone.startsWith("55") &&
      VALID_BR_DDDS.has(cleanPhone.slice(2, 4))
    ) {
      cleanPhone = cleanPhone.slice(2);
    }

    if (cleanPhone.length !== 10 && cleanPhone.length !== 11) {
      throw new Error("Informe um telefone válido com DDD (ex: (27) 99999-9999).");
    }

    const ddd = cleanPhone.slice(0, 2);
    if (!VALID_BR_DDDS.has(ddd)) {
      throw new Error(`O DDD (${ddd}) informado não é válido no Brasil. Confira o seu número.`);
    }

    if (cleanPhone.length === 11 && cleanPhone[2] !== "9") {
      throw new Error("Celular com 9 dígitos deve começar com 9 após o DDD. Ex: (27) 99999-9999.");
    }

    const { data: existingCustomer } = await supabase
      .from("customers")
      .select("id")
      .eq("tenant_id", tenant_id)
      .eq("phone", cleanPhone)
      .maybeSingle();

    if (existingCustomer) {
      customerId = existingCustomer.id;
      const updateCustomerFields: Record<string, any> = {};
      if (customer.name?.trim()) updateCustomerFields.name = customer.name.trim();
      if (customer.email) updateCustomerFields.email = customer.email;
      if (Object.keys(updateCustomerFields).length > 0) {
        await supabase.from("customers").update(updateCustomerFields).eq("id", customerId);
      }
    } else {
      const { data: newCustomer, error: cErr } = await supabase
        .from("customers")
        .insert([
          {
            tenant_id: tenant_id,
            name: customer.name,
            phone: cleanPhone,
            email: customer.email,
          },
        ])
        .select("id")
        .single();
      if (cErr) throw cErr;
      customerId = newCustomer.id;
    }

    // Limpar rascunhos pendentes abandonados ANTES da checagem de colisão e resolução de profissional
    const fifteenMinAgoMs = Date.now() - 15 * 60 * 1000;
    const fifteenMinAgo = new Date(fifteenMinAgoMs).toISOString();
    try {
      const { data: staleBookings } = await supabase
        .from("bookings")
        .select("id")
        .eq("tenant_id", tenant_id)
        .eq("status", "pending")
        .in("payment_mode", ["deposit", "full"])
        .or(`created_at.lt.${fifteenMinAgo},customer_id.eq.${customerId}`);

      if (staleBookings && staleBookings.length > 0) {
        const candidateIds = staleBookings.map((b: any) => b.id);
        const { data: paidRows } = await supabase
          .from("payments")
          .select("booking_id")
          .in("booking_id", candidateIds)
          .in("status", ["succeeded", "approved", "paid"]);
        const paidBookingIds = new Set((paidRows || []).map((p: any) => p.booking_id));
        const staleIds = candidateIds.filter((id: string) => !paidBookingIds.has(id));

        if (staleIds.length > 0) {
          await supabase.from("payments").delete().in("booking_id", staleIds).eq("status", "pending");
          await supabase.from("bookings").delete().in("id", staleIds).eq("status", "pending");
        }
      }
    } catch (_) {
      // Non-blocking cleanup
    }

    // ── Carregar profissionais, vínculos de serviço, jornada individual, bloqueios e reservas concorrentes ──
    const searchWindowStart = new Date(bookingStart.getTime() - 480 * 60 * 1000).toISOString();
    const [
      { data: allPros },
      { data: proServicesRows },
      { data: proWorkingRows },
      { data: activeBlocksRows },
      { data: activeBookingsRows },
    ] = await Promise.all([
      supabase
        .from("professionals")
        .select("id, name, active, status, agenda_color, offers_home_service, max_home_distance_km, home_fee, home_fee_type, home_fee_per_km")
        .eq("tenant_id", tenant_id),
      supabase
        .from("professional_services")
        .select("professional_id, service_id")
        .eq("tenant_id", tenant_id),
      supabase
        .from("professional_working_hours")
        .select("professional_id, weekday, is_working, open_time, close_time, lunch_start, lunch_end")
        .eq("tenant_id", tenant_id)
        .eq("weekday", bookingWeekday),
      supabase
        .from("professional_blocked_times")
        .select("id, professional_id, starts_at, ends_at")
        .eq("tenant_id", tenant_id)
        .lt("starts_at", bookingEnd.toISOString())
        .gt("ends_at", bookingStart.toISOString()),
      supabase
        .from("bookings")
        .select("id, customer_id, professional_id, scheduled_at, duration_minutes, buffer_minutes, status, payment_mode, created_at")
        .eq("tenant_id", tenant_id)
        .in("status", ["confirmed", "pending", "arrived", "in_progress"])
        .lt("scheduled_at", bookingEnd.toISOString())
        .gt("scheduled_at", searchWindowStart),
    ]);

    const activePros = (allPros || []).filter(
      (p: any) => p.active !== false && (!p.status || p.status === "active")
    );

    const evaluateProfessional = (pro: any): string | null => {
      // 1. Vínculo professional_services (se o profissional tem mapeamento, deve executar TODOS os serviços escolhidos)
      const linkedIds = (proServicesRows || [])
        .filter((ps: any) => ps.professional_id === pro.id)
        .map((ps: any) => ps.service_id);
      if (linkedIds.length > 0) {
        const missing = orderedServices.find((svc) => !linkedIds.includes(svc.id));
        if (missing) {
          return `O profissional selecionado não realiza o serviço "${missing.name}".`;
        }
      }

      // 2. Jornada individual do profissional (quando não houver período especial sobrescrevendo)
      if (!hasActiveSpecialPeriod) {
        const ph = (proWorkingRows || []).find((h: any) => h.professional_id === pro.id);
        if (ph) {
          if (ph.is_working === false) {
            return "O profissional selecionado não atende neste dia.";
          }
          const proOpen = ph.open_time
            ? parseTimeToMinutes(ph.open_time, effectiveSalonOpenMin, false)
            : effectiveSalonOpenMin;
          const proClose = ph.close_time
            ? parseTimeToMinutes(ph.close_time, effectiveSalonCloseMin, true)
            : effectiveSalonCloseMin;

          if (startMinOfDay < proOpen || endMinOfDay > proClose) {
            return isMultiService
              ? "Essa combinação ultrapassa o horário de atendimento do profissional. Escolha outro horário ou remova o serviço adicional."
              : "O horário selecionado está fora da jornada do profissional.";
          }

          const proLunchStart = ph.lunch_start
            ? parseTimeToMinutes(ph.lunch_start, -1, false)
            : effectiveSalonLunchStart;
          const proLunchEnd = ph.lunch_end
            ? parseTimeToMinutes(ph.lunch_end, -1, false)
            : effectiveSalonLunchEnd;

          if (
            proLunchStart !== null &&
            proLunchEnd !== null &&
            proLunchStart >= 0 &&
            proLunchEnd > proLunchStart &&
            startMinOfDay < proLunchEnd &&
            endMinOfDay > proLunchStart
          ) {
            return isMultiService
              ? "Essa combinação coincide com o intervalo do profissional. Escolha outro horário ou remova o serviço adicional."
              : "O horário selecionado coincide com o intervalo do profissional.";
          }
        }
      }

      // 3. Bloqueios manuais (do profissional ou do salão inteiro)
      const hasBlock = (activeBlocksRows || []).some(
        (blk: any) => blk.professional_id === null || blk.professional_id === pro.id
      );
      if (hasBlock) {
        return "Este horário ou dia está bloqueado para agendamentos. Por favor, escolha outro horário.";
      }

      // 4. Conflito com agendamentos existentes
      const hasCollision = (activeBookingsRows || []).some((b: any) => {
        if (b.professional_id !== pro.id) return false;
        if (
          b.status === "pending" &&
          b.payment_mode !== "local" &&
          ((b.created_at && new Date(b.created_at).getTime() < fifteenMinAgoMs) ||
            (customerId && b.customer_id === customerId))
        ) {
          return false;
        }
        const bStart = new Date(b.scheduled_at);
        const bDur = (b.duration_minutes ?? 30) + (b.buffer_minutes ?? 0);
        const bEnd = new Date(bStart.getTime() + bDur * 60 * 1000);
        return bookingStart.getTime() < bEnd.getTime() && bookingEnd.getTime() > bStart.getTime();
      });

      if (hasCollision) {
        return isMultiService
          ? "Já existe outro agendamento no horário dos serviços adicionais. Escolha outro horário ou remova o serviço adicional."
          : "Este horário acabou de ser preenchido por outro cliente. Por favor, escolha outro horário.";
      }

      return null;
    };

    let selectedProfessional: any = null;
    let travel_fee = 0;

    if (booking_mode === "home") {
      if (!professional_id || professional_id === "any") {
        throw new Error("Para atendimento a domicílio, escolha um profissional específico.");
      }

      selectedProfessional = activePros.find((p: any) => p.id === professional_id);
      if (!selectedProfessional) throw new Error("Profissional inválido ou inativo.");
      if (!selectedProfessional.offers_home_service) {
        throw new Error("Este profissional não realiza atendimentos a domicílio.");
      }

      if (!client_lat || !client_lng) {
        throw new Error("Coordenadas do cliente são obrigatórias para atendimento a domicílio.");
      }
      if (!tenantSettings || !tenantSettings.latitude || !tenantSettings.longitude) {
        throw new Error("O salão não possui coordenadas configuradas para calcular a distância.");
      }

      const distanceKm = haversineKm(
        { lat: client_lat, lng: client_lng },
        { lat: tenantSettings.latitude, lng: tenantSettings.longitude }
      );
      const proRadius =
        selectedProfessional.max_home_distance_km != null
          ? Number(selectedProfessional.max_home_distance_km)
          : 0;

      if (distanceKm > proRadius + 2.5) {
        throw new Error("A distância solicitada excede o limite de cobertura do profissional.");
      }

      if (selectedProfessional.home_fee_type === "per_km") {
        travel_fee = (selectedProfessional.home_fee_per_km || 0) * distanceKm;
      } else {
        travel_fee = selectedProfessional.home_fee || 0;
      }

      const err = evaluateProfessional(selectedProfessional);
      if (err) {
        if (cleanIdempotencyKey) {
          const { data: raceBooking } = await supabase
            .from("bookings")
            .select("id, order_number, amount_total, amount_paid, duration_minutes, buffer_minutes")
            .eq("tenant_id", tenant_id)
            .eq("idempotency_key", cleanIdempotencyKey)
            .not("status", "in", "(canceled,no_show)")
            .maybeSingle();
          if (raceBooking) {
            return new Response(
              JSON.stringify({ success: true, deduplicated: true, booking: raceBooking }),
              { headers: { ...corsHeaders, "Content-Type": "application/json" } }
            );
          }
        }
        throw new Error(err);
      }
    } else if (professional_id && professional_id !== "any") {
      selectedProfessional = activePros.find((p: any) => p.id === professional_id);
      if (!selectedProfessional) throw new Error("Profissional inválido ou inativo.");
      const err = evaluateProfessional(selectedProfessional);
      if (err) {
        if (cleanIdempotencyKey) {
          const { data: raceBooking } = await supabase
            .from("bookings")
            .select("id, order_number, amount_total, amount_paid, duration_minutes, buffer_minutes")
            .eq("tenant_id", tenant_id)
            .eq("idempotency_key", cleanIdempotencyKey)
            .not("status", "in", "(canceled,no_show)")
            .maybeSingle();
          if (raceBooking) {
            return new Response(
              JSON.stringify({ success: true, deduplicated: true, booking: raceBooking }),
              { headers: { ...corsHeaders, "Content-Type": "application/json" } }
            );
          }
        }
        throw new Error(err);
      }
    } else {
      // "Qualquer profissional": escolhe automaticamente um profissional livre capaz de fazer TODOS os serviços em sequência
      if (activePros.length > 0) {
        const eligiblePros = activePros.filter((pro: any) => evaluateProfessional(pro) === null);
        if (eligiblePros.length === 0) {
          const firstReason = evaluateProfessional(activePros[0]);
          throw new Error(
            firstReason ||
            "Nenhum profissional disponível para realizar todos os serviços selecionados neste horário."
          );
        }
        selectedProfessional = eligiblePros[0];
      } else {
        // Salão sem profissional cadastrado: ainda checa bloqueios gerais do salão
        const hasSalonBlock = (activeBlocksRows || []).some((blk: any) => blk.professional_id === null);
        if (hasSalonBlock) {
          throw new Error("Este horário ou dia está bloqueado para agendamentos. Por favor, escolha outro horário.");
        }
      }
    }

    const resolvedProId = selectedProfessional?.id ?? null;
    const resolvedProColor = selectedProfessional?.agenda_color || null;

    // ── Cálculo financeiro exclusivamente no servidor (nunca confia em valores do frontend) ──
    const servicesSubtotal = orderedServices.reduce(
      (sum, svc) =>
        sum +
        Number(svc.price || 0) +
        (booking_mode === "home" ? Number(svc.home_price_extra || 0) : 0),
      0
    );
    const amount_total = Number((servicesSubtotal + travel_fee).toFixed(2));
    const depositPct = (tenantSettings?.deposit_percentage ?? 50) / 100;

    let amount_paid = 0;
    if (payment_scope === "full" && payment_method !== "cash") {
      amount_paid = amount_total;
    } else if (payment_scope === "partial" && payment_method !== "cash") {
      amount_paid = Number((amount_total * depositPct).toFixed(2));
    }

    const code = Math.random().toString(36).substring(2, 8).toUpperCase();
    const accessCode = Math.random().toString(36).substring(2, 12);
    const isOnlinePending = payment_scope !== "local" && payment_method !== "cash";
    const resolvedPaymentMethod =
      payment_scope === "local" || payment_method === "cash"
        ? "local"
        : payment_method === "card"
          ? "card"
          : "pix";

    const { data: newBooking, error: bErr } = await supabase
      .from("bookings")
      .insert([
        {
          tenant_id: tenant_id,
          customer_id: customerId,
          professional_id: resolvedProId,
          service_id: service_id,
          order_number: code,
          scheduled_at: scheduled_at,
          duration_minutes: totalServiceDuration,
          buffer_minutes: finalBufferMinutes,
          pro_color: resolvedProColor,
          status: isOnlinePending ? "pending" : "confirmed",
          confirmation_status: "pending",
          booking_source: "online",
          payment_method: resolvedPaymentMethod,
          payment_status: "pending",
          payment_mode:
            payment_scope === "full"
              ? "full"
              : payment_scope === "partial"
                ? "deposit"
                : "local",
          amount_paid: amount_paid,
          amount_total: amount_total,
          amount_due: amount_total,
          notes: customer_notes,
          access_code: accessCode,
          service_location: booking_mode,
          client_address: booking_mode === "home" ? client_address : null,
          client_lat: booking_mode === "home" ? client_lat : null,
          client_lng: booking_mode === "home" ? client_lng : null,
          travel_fee: booking_mode === "home" ? travel_fee : 0,
          idempotency_key: cleanIdempotencyKey,
        },
      ])
      .select("id, order_number, amount_total, amount_paid, duration_minutes, buffer_minutes")
      .single();

    if (bErr) {
      // Idempotência sob concorrência: mesmo que o trigger de conflito ou índice único dispare antes na 2ª requisição paralela
      if (cleanIdempotencyKey) {
        const { data: raceBooking } = await supabase
          .from("bookings")
          .select("id, order_number, amount_total, amount_paid, duration_minutes, buffer_minutes")
          .eq("tenant_id", tenant_id)
          .eq("idempotency_key", cleanIdempotencyKey)
          .not("status", "in", "(canceled,no_show)")
          .maybeSingle();
        if (raceBooking) {
          return new Response(
            JSON.stringify({ success: true, deduplicated: true, booking: raceBooking }),
            { headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }
      }
      throw bErr;
    }

    // Inserir itens normalizados em booking_services
    const bookingServiceRows = orderedServices.map((svc, idx) => ({
      tenant_id: tenant_id,
      booking_id: newBooking.id,
      service_id: svc.id,
      service_name: svc.name || "Serviço",
      price: Number(svc.price || 0),
      home_price_extra: booking_mode === "home" ? Number(svc.home_price_extra || 0) : 0,
      duration_minutes: Number(svc.duration_minutes) || 30,
      buffer_minutes: Number(svc.buffer_minutes || 0),
      sort_order: idx,
      is_primary: idx === 0,
    }));

    const { error: bsErr } = await supabase.from("booking_services").insert(bookingServiceRows);
    if (bsErr) {
      // Rollback limpo para nunca deixar booking sem seus itens
      await supabase.from("bookings").delete().eq("id", newBooking.id);
      throw new Error("Erro ao registrar os serviços do agendamento. Tente novamente.");
    }

    // Atualiza texto da notificação do sino em agendamentos locais com múltiplos serviços
    if (!isOnlinePending && isMultiService && newBooking?.id) {
      const multiLabel = orderedServices.map((s) => s.name).join(" + ");
      const primaryName = orderedServices[0]?.name || "Serviço";
      try {
        const { data: notifRow } = await supabase
          .from("notifications")
          .select("id, description")
          .eq("booking_id", newBooking.id)
          .eq("type", "booking_new")
          .maybeSingle();
        if (notifRow?.id && typeof notifRow.description === "string") {
          const updatedDesc = notifRow.description.replace(primaryName, multiLabel);
          await supabase
            .from("notifications")
            .update({ description: updatedDesc })
            .eq("id", notifRow.id);
        }
      } catch (_) { }
    }

    // Dispara Web Push apenas se o agendamento já nasceu confirmado (pagamento local)
    if (!isOnlinePending && newBooking?.id) {
      await dispatchBookingPushEvent(supabase, newBooking.id, "booking_new").catch(() => { });
    }

    return new Response(
      JSON.stringify({
        success: true,
        booking: {
          ...newBooking,
          booking_services: bookingServiceRows,
        },
      }),
      {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      }
    );
  } catch (error: any) {
    console.error(error);
    return new Response(JSON.stringify({ error: error.message }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
      status: 200,
    });
  }
});

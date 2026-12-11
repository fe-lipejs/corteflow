export interface BookingServiceItem {
  id?: string;
  service_id: string;
  service_name: string;
  price: number;
  home_price_extra?: number;
  duration_minutes: number;
  buffer_minutes?: number;
  sort_order: number;
  is_primary: boolean;
}

export function getBookingServiceItems(booking: any): BookingServiceItem[] {
  if (!booking) return [];

  const rawList = Array.isArray(booking.booking_services) ? booking.booking_services : [];
  if (rawList.length > 0) {
    return [...rawList]
      .sort((a: any, b: any) => (Number(a.sort_order) || 0) - (Number(b.sort_order) || 0))
      .map((item: any, idx: number) => ({
        id: item.id,
        service_id: item.service_id || booking.service_id || '',
        service_name: item.service_name || item.name || 'Serviço',
        price: Number(item.price || 0),
        home_price_extra: Number(item.home_price_extra || 0),
        duration_minutes: Number(item.duration_minutes || 30),
        buffer_minutes: Number(item.buffer_minutes || 0),
        sort_order: Number(item.sort_order ?? idx),
        is_primary: Boolean(item.is_primary ?? idx === 0),
      }));
  }

  const primary = Array.isArray(booking.service)
    ? booking.service[0]
    : booking.service || (Array.isArray(booking.services) ? booking.services[0] : booking.services);

  if (primary?.name || booking.service_id) {
    return [
      {
        service_id: primary?.id || booking.service_id || '',
        service_name: primary?.name || 'Serviço',
        price: Number(primary?.price ?? booking.amount_total ?? 0),
        home_price_extra: 0,
        duration_minutes: Number(booking.duration_minutes ?? primary?.duration_minutes ?? 30),
        buffer_minutes: Number(booking.buffer_minutes ?? primary?.buffer_minutes ?? 0),
        sort_order: 0,
        is_primary: true,
      },
    ];
  }

  return [];
}

export function formatBookingServicesLabel(booking: any, fallback = 'Serviço'): string {
  const items = getBookingServiceItems(booking);
  if (items.length === 0) return fallback;
  return items.map((i) => i.service_name).filter(Boolean).join(' + ') || fallback;
}

export function getBookingTotalDuration(booking: any): number {
  if (!booking) return 0;
  const direct = Number(booking.duration_minutes || 0);
  if (direct > 0) return direct;
  const items = getBookingServiceItems(booking);
  if (items.length > 0) {
    return items.reduce((acc, item, idx) => {
      const dur = Number(item.duration_minutes || 0);
      const interBuf = idx < items.length - 1 ? Number(item.buffer_minutes || 0) : 0;
      return acc + dur + interBuf;
    }, 0);
  }
  return Number(booking.services?.duration_minutes || booking.service?.duration_minutes || 0);
}

export function formatDurationCompact(minutes: number | null | undefined): string {
  const minsVal = Math.max(0, Math.round(Number(minutes) || 0));
  if (minsVal <= 0) return '0 min';
  const hrs = Math.floor(minsVal / 60);
  const mins = minsVal % 60;
  if (hrs > 0 && mins > 0) return `${hrs}h ${mins}min`;
  if (hrs > 0) return `${hrs}h`;
  return `${mins} min`;
}

// Общие правила сайта, календаря администратора и Google Apps Script.
function roomRates(state, hall) {
  const months = state.months || {};
  const month = key => months[hall.id + ':' + key.slice(0, 7)] || {};
  const closed = key => month(key).closed ?? (key.slice(0, 7) >= '2028-01');
  const rate = (key, field) => month(key)[field] ?? hall[field];
  const season = year => month(year + '-12').holiday || {
    start: year + '-12-31', end: (Number(year) + 1) + '-01-02', total: hall.priceNewYear
  };
  const holiday = key => {
    const m = key.slice(5, 7);
    if (m !== '12' && m !== '01') return null;
    const p = season(Number(key.slice(0, 4)) - (m === '01' ? 1 : 0));
    return p.total && key >= p.start && key < p.end ? p : null;
  };
  const special = key => {
    const daily = month(key).daily || {};
    const old = (state.prices || {})[key];
    return Object.prototype.hasOwnProperty.call(daily, key) ? daily[key] :
      typeof old === 'number' ? old : old && old[hall.id];
  };
  const price = key => {
    const p = holiday(key);
    if (p) {
      const nights = (Date.parse(p.end) - Date.parse(p.start)) / 86400000;
      return Math.floor(p.total / nights) + Number((Date.parse(key) - Date.parse(p.start)) / 86400000 < p.total % nights);
    }
    const day = new Date(key + 'T00:00:00Z').getUTCDay();
    return special(key) || rate(key, day === 5 ? 'priceFriday' : day === 6 ? 'priceSaturday' : 'priceWeekday');
  };
  return { month, closed, rate, season, holiday, special, price };
}

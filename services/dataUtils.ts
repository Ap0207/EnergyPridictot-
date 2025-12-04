import { EnergyDataPoint, AggregatedData } from '../types';

// Month map for the specific format "01-Jan"
const monthMap: { [key: string]: number } = {
  jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
  jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11
};

// Native helper to replace date-fns/format
export const formatDate = (d: Date, formatStr: string): string => {
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const YYYY = d.getFullYear();
  const MMM = months[d.getMonth()];
  const MM = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const HH = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');

  if (formatStr === 'yyyy-MM-dd HH:mm') return `${YYYY}-${MM}-${dd} ${HH}:${mm}`;
  if (formatStr === 'MMM yyyy') return `${MMM} ${YYYY}`;
  if (formatStr === 'MMM dd') return `${MMM} ${dd}`;
  if (formatStr === 'MMM dd yyyy') return `${MMM} ${dd} ${YYYY}`;
  
  return d.toDateString();
};

// Native helper to replace date-fns/getWeek
export const getWeekNumber = (d: Date): number => {
  const date = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const dayNum = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  return Math.ceil((((date.getTime() - yearStart.getTime()) / 86400000) + 1) / 7);
};

export const parseCSV = (csvText: string): EnergyDataPoint[] => {
  const lines = csvText.split('\n');
  const data: EnergyDataPoint[] = [];

  // Skip header if it exists (check for "Year")
  let startIndex = 0;
  if (lines[0].toLowerCase().includes('year') || lines[0].toLowerCase().includes('demand')) {
    startIndex = 1;
  }

  for (let i = startIndex; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;

    const parts = line.split(',');
    
    if (parts.length < 3) continue;

    const yearStr = parts[0].trim();
    const dateStrRaw = parts[1].trim(); // "01-Jan 00:00"
    const demandStr = parts[2].trim();

    const year = parseInt(yearStr);
    const demand = parseFloat(demandStr);

    if (isNaN(year) || isNaN(demand)) continue;

    // Parse "01-Jan 00:00"
    const [dayMonth, time] = dateStrRaw.split(' ');
    if (!dayMonth || !time) continue;

    const [dayStr, monthStr] = dayMonth.split('-');
    const [hourStr] = time.split(':');

    const day = parseInt(dayStr);
    const month = monthMap[monthStr.toLowerCase()]; // Case insensitive
    const hour = parseInt(hourStr);

    if (month === undefined || isNaN(day) || isNaN(hour)) continue;

    const date = new Date(year, month, day, hour, 0, 0);
    
    data.push({
      timestamp: date.getTime(),
      dateStr: formatDate(date, 'yyyy-MM-dd HH:mm'),
      year,
      month,
      day,
      hour,
      dayOfWeek: date.getDay(),
      demand
    });
  }

  return data.sort((a, b) => a.timestamp - b.timestamp);
};

export const aggregateByMonth = (data: EnergyDataPoint[]): AggregatedData[] => {
  const map = new Map<string, { actualSum: number; predSum: number; count: number }>();

  data.forEach(d => {
    const key = formatDate(new Date(d.timestamp), 'MMM yyyy');
    if (!map.has(key)) map.set(key, { actualSum: 0, predSum: 0, count: 0 });
    
    const entry = map.get(key)!;
    entry.actualSum += d.demand;
    if (d.predicted !== undefined && !isNaN(d.predicted)) {
        entry.predSum += d.predicted;
    }
    entry.count++;
  });

  return Array.from(map.entries()).map(([name, val]) => ({
    name,
    actual: val.actualSum / val.count,
    predicted: val.predSum / val.count,
    count: val.count
  }));
};

export const aggregateByWeek = (data: EnergyDataPoint[]): AggregatedData[] => {
  const map = new Map<string, { actualSum: number; predSum: number; count: number }>();

  data.forEach(d => {
    const date = new Date(d.timestamp);
    const week = getWeekNumber(date);
    const year = date.getFullYear();
    const key = `W${week} ${year}`;
    
    if (!map.has(key)) map.set(key, { actualSum: 0, predSum: 0, count: 0 });
    
    const entry = map.get(key)!;
    entry.actualSum += d.demand;
    if (d.predicted !== undefined && !isNaN(d.predicted)) {
        entry.predSum += d.predicted;
    }
    entry.count++;
  });

  return Array.from(map.entries()).map(([name, val]) => ({
    name,
    actual: val.actualSum / val.count,
    predicted: val.predSum / val.count,
    count: val.count
  }));
};
export interface EnergyDataPoint {
  timestamp: number; // Unix timestamp
  dateStr: string; // For display
  year: number;
  month: number; // 0-11
  day: number;
  hour: number;
  dayOfWeek: number; // 0-6
  demand: number; // MW
  predicted?: number; // MW
}

export interface AggregatedData {
  name: string;
  actual: number;
  predicted: number;
  count: number;
}

export enum AppState {
  IDLE = 'IDLE',
  PARSING = 'PARSING',
  TRAINING = 'TRAINING',
  PREDICTING = 'PREDICTING',
  READY = 'READY',
  ERROR = 'ERROR'
}

export interface ModelStats {
  mse: number;
  mae: number;
  rmse: number;
  mape: number;
  r2: number;
  trainingDataSize: number;
  predictionDataSize: number;
}
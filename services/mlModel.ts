import { EnergyDataPoint } from "../types";

/**
 * A lightweight multivariate linear regression implementation using Least Squares.
 * We use seasonal features to capture the cyclical nature of energy demand.
 */

// 1. Feature Engineering
const getFeatures = (d: EnergyDataPoint): number[] => {
  // Seasonality features
  // Day of Year (approximate)
  const startOfYear = new Date(d.year, 0, 0).getTime();
  const diff = d.timestamp - startOfYear;
  const oneDay = 1000 * 60 * 60 * 24;
  const dayOfYear = Math.floor(diff / oneDay);

  // Cycles
  const pi = Math.PI;
  
  // Daily Cycle (24 hours)
  const hourSin = Math.sin((2 * pi * d.hour) / 24);
  const hourCos = Math.cos((2 * pi * d.hour) / 24);

  // Weekly Cycle (7 days)
  const weekSin = Math.sin((2 * pi * d.dayOfWeek) / 7);
  const weekCos = Math.cos((2 * pi * d.dayOfWeek) / 7);

  // Annual Cycle (365 days)
  const yearSin = Math.sin((2 * pi * dayOfYear) / 365);
  const yearCos = Math.cos((2 * pi * dayOfYear) / 365);

  // Trend features
  const trend = d.timestamp / 10000000000; // Scaled timestamp

  return [1, trend, hourSin, hourCos, weekSin, weekCos, yearSin, yearCos]; // 1 is bias
};

// 2. Matrix Operations
const transpose = (matrix: number[][]): number[][] => {
  return matrix[0].map((_, colIndex) => matrix.map(row => row[colIndex]));
};

const multiply = (m1: number[][], m2: number[][]): number[][] => {
  const r1 = m1.length;
  const c1 = m1[0].length;
  const c2 = m2[0].length;
  const res = new Array(r1).fill(0).map(() => new Array(c2).fill(0));
  
  for (let i = 0; i < r1; i++) {
    for (let j = 0; j < c2; j++) {
      let sum = 0;
      for (let k = 0; k < c1; k++) {
        sum += m1[i][k] * m2[k][j];
      }
      res[i][j] = sum;
    }
  }
  return res;
};

// Gaussian elimination for matrix inversion
const invert = (A: number[][]): number[][] => {
  const n = A.length;
  const I = new Array(n).fill(0).map((_, i) => new Array(n).fill(0).map((_, j) => (i === j ? 1 : 0)));
  const M = A.map(row => [...row]); // Copy

  for (let i = 0; i < n; i++) {
    let pivot = M[i][i];
    // Simple pivot selection to improve stability slightly (though Ridge is better)
    if (Math.abs(pivot) < 1e-10) {
       // Try to find a non-zero pivot in this column
       let swapRow = -1;
       for(let r = i + 1; r < n; r++) {
         if(Math.abs(M[r][i]) > 1e-10) {
           swapRow = r;
           break;
         }
       }
       if(swapRow !== -1) {
         [M[i], M[swapRow]] = [M[swapRow], M[i]];
         [I[i], I[swapRow]] = [I[swapRow], I[i]];
         pivot = M[i][i];
       } else {
         // Still zero? Matrix is singular. Return identity as fallback to avoid crash (will produce garbage but no crash)
         console.warn("Matrix singular, inversion failed.");
         return new Array(n).fill(0).map((_, r) => new Array(n).fill(0).map((_, c) => (r === c ? 1 : 0)));
       }
    }

    for (let j = 0; j < n; j++) {
      M[i][j] /= pivot;
      I[i][j] /= pivot;
    }
    for (let k = 0; k < n; k++) {
      if (k !== i) {
        const factor = M[k][i];
        for (let j = 0; j < n; j++) {
          M[k][j] -= factor * M[i][j];
          I[k][j] -= factor * I[i][j];
        }
      }
    }
  }
  return I;
};

export const trainAndPredict = async (
  data: EnergyDataPoint[],
  onProgress: (msg: string) => void
): Promise<{ 
  updatedData: EnergyDataPoint[]; 
  mse: number; 
  mae: number;
  rmse: number;
  mape: number;
  r2: number;
}> => {
  
  onProgress("Preparing datasets...");

  // Sort data
  const sorted = [...data].sort((a, b) => a.timestamp - b.timestamp);

  // Split: Train on all except last year (approx 8760 hours)
  // However, user wants to compare with last 1 year.
  // So Train set = Total - 1 year.
  // Test set = Last 1 year.
  
  const oneYearMS = 365 * 24 * 60 * 60 * 1000;
  const lastTimestamp = sorted[sorted.length - 1].timestamp;
  const cutoff = lastTimestamp - oneYearMS;

  const trainSet = sorted.filter(d => d.timestamp < cutoff);
  const testSet = sorted.filter(d => d.timestamp >= cutoff);

  if (trainSet.length === 0 || testSet.length === 0) {
     throw new Error("Not enough data to split into train/test sets (Need at least 1 year + 1 hour)");
  }

  onProgress(`Training on ${trainSet.length} points...`);

  // Prepare Matrices
  // X: [n_samples, n_features]
  // Y: [n_samples, 1]
  
  const X_train = trainSet.map(d => getFeatures(d));
  const Y_train = trainSet.map(d => [d.demand]);

  // 1. Xt
  const Xt = transpose(X_train);
  
  // 2. Xt * X (Result is 8x8)
  onProgress("Calculating correlation matrix...");
  // Use a small delay to let UI render
  await new Promise(r => setTimeout(r, 10)); 
  const XtX = multiply(Xt, X_train);

  // Ridge Regression: Add lambda to diagonal to prevent singular matrix
  const lambda = 0.1;
  for (let i = 0; i < XtX.length; i++) {
    XtX[i][i] += lambda;
  }

  // 3. Inverse (8x8)
  const XtX_inv = invert(XtX);

  // 4. Xt * Y
  const XtY = multiply(Xt, Y_train);

  // 5. Theta
  const theta = multiply(XtX_inv, XtY); // [8, 1]

  onProgress("Model trained. Generating predictions...");

  // Predict on ALL data for visualization
  const allDataWithPreds = sorted.map(d => {
    const x = [getFeatures(d)]; // [1, 8]
    const y_pred = multiply(x, theta)[0][0];
    return { ...d, predicted: y_pred };
  });

  // Calculate Metrics on Test Set
  let sumSquaredError = 0;
  let sumAbsError = 0;
  let sumAbsPercError = 0;
  let sumActual = 0;
  let count = 0;
  const actuals: number[] = [];

  allDataWithPreds.forEach(d => {
    if (d.timestamp >= cutoff) {
      const actual = d.demand;
      const predicted = d.predicted || 0;
      const diff = actual - predicted;
      
      sumSquaredError += diff * diff;
      sumAbsError += Math.abs(diff);
      if (actual !== 0) {
        sumAbsPercError += Math.abs(diff / actual);
      }
      
      sumActual += actual;
      actuals.push(actual);
      count++;
    }
  });

  const mse = sumSquaredError / count;
  const mae = sumAbsError / count;
  const rmse = Math.sqrt(mse);
  const mape = (sumAbsPercError / count) * 100;

  // Calculate R-squared
  const meanActual = sumActual / count;
  let ssTot = 0;
  actuals.forEach(a => {
    ssTot += Math.pow(a - meanActual, 2);
  });
  
  // R2 = 1 - (SS_res / SS_tot)
  const r2 = ssTot === 0 ? 0 : 1 - (sumSquaredError / ssTot);

  return {
    updatedData: allDataWithPreds,
    mse,
    mae,
    rmse,
    mape,
    r2
  };
};
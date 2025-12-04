import React, { useState, useCallback, useMemo } from 'react';
import { FileUp, Play, Save, AlertCircle, Loader2, BarChart3, Calendar, Activity, CheckCircle2, TrendingUp } from 'lucide-react';
import { parseCSV, aggregateByMonth, aggregateByWeek, formatDate } from './services/dataUtils';
import { trainAndPredict } from './services/mlModel';
import { EnergyDataPoint, AppState, ModelStats } from './types';
import { ChartContainer } from './components/ChartContainer';
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer,
  BarChart, Bar, Rectangle
} from 'recharts';

type TimeFrame = '1W' | '1M' | '3M' | '6M' | '1Y' | 'ALL';

const App: React.FC = () => {
  const [state, setState] = useState<AppState>(AppState.IDLE);
  const [data, setData] = useState<EnergyDataPoint[]>([]);
  const [stats, setStats] = useState<ModelStats | null>(null);
  const [statusMessage, setStatusMessage] = useState("");
  const [timeFrame, setTimeFrame] = useState<TimeFrame>('1Y');

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setState(AppState.PARSING);
    setStatusMessage("Parsing CSV...");

    const reader = new FileReader();
    reader.onload = (evt) => {
      try {
        const text = evt.target?.result as string;
        const parsedData = parseCSV(text);
        if (parsedData.length === 0) {
          throw new Error("No valid data found.");
        }
        setData(parsedData);
        setState(AppState.READY);
        setStatusMessage(`Loaded ${parsedData.length.toLocaleString()} data points.`);
      } catch (err) {
        console.error(err);
        setState(AppState.ERROR);
        setStatusMessage("Error parsing file. Ensure format matches 'Year, Date(01-Jan 00:00), Demand'.");
      }
    };
    reader.readAsText(file);
  };

  const handleTrain = async () => {
    if (data.length === 0) return;

    try {
      setState(AppState.TRAINING);
      setStatusMessage("Initializing training...");
      
      // Use setTimeout to allow UI to update before heavy calculation
      setTimeout(async () => {
        try {
          const { updatedData, mse, mae, rmse, mape, r2 } = await trainAndPredict(data, (msg) => setStatusMessage(msg));
          
          setData(updatedData);
          
          // Calculate split stats
          const oneYearMS = 365 * 24 * 60 * 60 * 1000;
          const lastTs = updatedData[updatedData.length - 1].timestamp;
          const testCount = updatedData.filter(d => d.timestamp >= lastTs - oneYearMS).length;

          setStats({
            mse,
            mae,
            rmse,
            mape,
            r2,
            trainingDataSize: updatedData.length - testCount,
            predictionDataSize: testCount
          });

          setState(AppState.PREDICTING);
          setStatusMessage("Training complete. Predictions generated.");
        } catch (e) {
          console.error(e);
          setState(AppState.ERROR);
          setStatusMessage("Training failed. Please check data quality.");
        }
      }, 100);

    } catch (err) {
      setState(AppState.ERROR);
    }
  };

  const handleSave = () => {
    if (data.length === 0 || !data[0].predicted) return;

    const headers = "Year,Date,Hour,Actual_Demand,Predicted_Demand\n";
    const rows = data.map(d => 
      `${d.year},${d.dateStr.split(' ')[0]},${d.hour},${d.demand.toFixed(2)},${d.predicted?.toFixed(2) || ''}`
    ).join('\n');

    const blob = new Blob([headers + rows], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'energy_predictions.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  // Filter Data based on TimeFrame
  const chartData = useMemo(() => {
    if (data.length === 0) return [];
    
    // Find the last available date in the dataset to act as "Now"
    const lastTs = data[data.length - 1].timestamp;
    
    let cutoff = 0;
    const day = 24 * 60 * 60 * 1000;
    
    switch(timeFrame) {
      case '1W': cutoff = lastTs - 7 * day; break;
      case '1M': cutoff = lastTs - 30 * day; break;
      case '3M': cutoff = lastTs - 90 * day; break;
      case '6M': cutoff = lastTs - 180 * day; break;
      case '1Y': cutoff = lastTs - 365 * day; break;
      case 'ALL': cutoff = 0; break;
    }

    const filtered = data.filter(d => d.timestamp >= cutoff);

    // Prepare for Recharts
    // If we have too many points, we downsample but MUST ensure unique keys/labels for XAxis
    const maxPoints = 2000;
    let displayData = filtered;

    if (filtered.length > maxPoints) {
       const step = Math.ceil(filtered.length / maxPoints);
       displayData = filtered.filter((_, i) => i % step === 0);
    }

    // Determine label format based on time frame to prevent duplicate X-axis categories
    // For 1Y or ALL, we must include the year
    const labelFormat = (timeFrame === 'ALL' || timeFrame === '1Y') ? 'MMM dd yyyy' : 
                        (timeFrame === '1W' || timeFrame === '1M') ? 'MMM dd HH:mm' : 'MMM dd';

    return displayData.map(d => ({
        timestamp: d.timestamp,
        dateLabel: formatDate(new Date(d.timestamp), labelFormat),
        Actual: d.demand,
        Predicted: d.predicted
    }));

  }, [data, timeFrame]);

  const monthlyData = useMemo(() => aggregateByMonth(data), [data]);
  
  // Weekly data filters based on the selected timeframe if relevant, or defaults to last year
  const weeklyData = useMemo(() => {
     // Always show last year trend for weekly to be useful
     const lastTs = data[data.length - 1]?.timestamp || 0;
     const oneYearAgo = lastTs - (365 * 24 * 60 * 60 * 1000);
     const sliced = data.filter(d => d.timestamp >= oneYearAgo);
     return aggregateByWeek(sliced);
  }, [data]);

  return (
    <div className="min-h-screen flex flex-col">
      {/* Header */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="bg-brand-600 p-2 rounded-lg">
              <BarChart3 className="w-6 h-6 text-white" />
            </div>
            <h1 className="text-xl font-bold text-slate-900">EnergyCast Pro</h1>
          </div>
          <div className="flex items-center gap-4">
            {state === AppState.PREDICTING && (
               <button 
               onClick={handleSave}
               className="flex items-center gap-2 px-4 py-2 bg-green-600 hover:bg-green-700 text-white rounded-lg text-sm font-medium transition-colors"
             >
               <Save className="w-4 h-4" />
               Save CSV
             </button>
            )}
          </div>
        </div>
      </header>

      <main className="flex-grow bg-slate-50 p-4 sm:p-8">
        <div className="max-w-7xl mx-auto space-y-8">
          
          {/* Control Panel */}
          <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-6">
            <div className="flex flex-col md:flex-row items-center justify-between gap-6">
              <div className="w-full md:w-auto flex flex-col gap-2">
                <label className="block text-sm font-medium text-slate-700">Upload Historical Data (CSV)</label>
                <div className="relative">
                  <input 
                    type="file" 
                    accept=".csv"
                    onChange={handleFileUpload}
                    className="block w-full text-sm text-slate-500
                      file:mr-4 file:py-2 file:px-4
                      file:rounded-full file:border-0
                      file:text-sm file:font-semibold
                      file:bg-brand-50 file:text-brand-700
                      hover:file:bg-brand-100
                      cursor-pointer"
                  />
                </div>
                <p className="text-xs text-slate-500">Format: Year, Date(01-Jan 00:00), Demand</p>
              </div>

              <div className="w-full md:w-auto flex flex-col items-end gap-2">
                 <div className="flex items-center gap-4">
                    <div className="text-right">
                      <div className={`text-sm font-medium ${state === AppState.ERROR ? 'text-red-600' : 'text-slate-600'}`}>
                        {statusMessage || "Waiting for data..."}
                      </div>
                    </div>

                    <button 
                      onClick={handleTrain}
                      disabled={state !== AppState.READY && state !== AppState.PREDICTING}
                      className={`flex items-center gap-2 px-6 py-3 rounded-lg text-sm font-bold shadow-sm transition-all
                        ${state === AppState.READY || state === AppState.PREDICTING
                          ? 'bg-brand-600 text-white hover:bg-brand-700 shadow-brand-200' 
                          : 'bg-slate-100 text-slate-400 cursor-not-allowed'}`}
                    >
                      {state === AppState.TRAINING ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Play className="w-4 h-4" />
                      )}
                      {state === AppState.PREDICTING ? "Retrain" : "Train & Predict"}
                    </button>
                 </div>
              </div>
            </div>
            
            {/* Stats Grid */}
            {stats && (
               <div className="mt-6 grid grid-cols-2 md:grid-cols-4 gap-4 border-t border-slate-100 pt-6">
                 <div className="p-3 bg-slate-50 rounded-lg">
                    <div className="flex items-center gap-2 text-xs text-slate-500 mb-1">
                      <Activity className="w-3 h-3" /> MAE
                    </div>
                    <div className="text-lg font-bold text-slate-900">{stats.mae.toFixed(2)} MW</div>
                 </div>
                 <div className="p-3 bg-slate-50 rounded-lg">
                    <div className="flex items-center gap-2 text-xs text-slate-500 mb-1">
                      <TrendingUp className="w-3 h-3" /> RMSE
                    </div>
                    <div className="text-lg font-bold text-slate-900">{stats.rmse.toFixed(2)} MW</div>
                 </div>
                 <div className="p-3 bg-slate-50 rounded-lg">
                    <div className="flex items-center gap-2 text-xs text-slate-500 mb-1">
                      <CheckCircle2 className="w-3 h-3" /> MAPE
                    </div>
                    <div className="text-lg font-bold text-slate-900">{stats.mape.toFixed(2)}%</div>
                 </div>
                 <div className="p-3 bg-slate-50 rounded-lg">
                    <div className="flex items-center gap-2 text-xs text-slate-500 mb-1">
                      <BarChart3 className="w-3 h-3" /> R-Squared
                    </div>
                    <div className="text-lg font-bold text-slate-900">{stats.r2.toFixed(4)}</div>
                 </div>
               </div>
            )}
          </div>

          {/* Visualizations Grid */}
          {state === AppState.PREDICTING && (
            <div className="space-y-8">
              
              {/* Main Comparison Chart */}
              <div className="flex flex-col gap-4">
                <div className="flex items-center justify-between">
                   <h2 className="text-lg font-bold text-slate-800">Demand Forecast</h2>
                   
                   {/* Time Frame Selector */}
                   <div className="flex bg-white rounded-lg shadow-sm border border-slate-200 p-1">
                      {(['1W', '1M', '3M', '6M', '1Y', 'ALL'] as TimeFrame[]).map(tf => (
                        <button
                          key={tf}
                          onClick={() => setTimeFrame(tf)}
                          className={`px-3 py-1.5 text-xs font-medium rounded-md transition-all ${
                            timeFrame === tf 
                              ? 'bg-brand-600 text-white shadow-sm' 
                              : 'text-slate-600 hover:bg-slate-100'
                          }`}
                        >
                          {tf}
                        </button>
                      ))}
                   </div>
                </div>

                <div className="h-[450px]">
                  <ChartContainer title={`Actual vs Predicted Demand (${timeFrame})`} className="h-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={chartData} margin={{ top: 10, right: 30, left: 10, bottom: 5 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                        <XAxis 
                          dataKey="dateLabel" 
                          stroke="#64748b" 
                          fontSize={11} 
                          tickMargin={10} 
                          minTickGap={30}
                        />
                        <YAxis stroke="#64748b" fontSize={11} label={{ value: 'MW', angle: -90, position: 'insideLeft' }} />
                        <Tooltip 
                          contentStyle={{ backgroundColor: '#fff', borderRadius: '8px', border: '1px solid #e2e8f0', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)' }}
                          formatter={(value: any) => [typeof value === 'number' ? value.toFixed(2) : value, 'MW']}
                        />
                        <Legend verticalAlign="top" height={36}/>
                        <Line type="monotone" dataKey="Actual" stroke="#3b82f6" strokeWidth={1.5} dot={false} activeDot={{ r: 4 }} />
                        <Line type="monotone" dataKey="Predicted" stroke="#f59e0b" strokeWidth={1.5} dot={false} strokeDasharray="4 4" />
                      </LineChart>
                    </ResponsiveContainer>
                  </ChartContainer>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
                {/* Monthly Aggregation */}
                <div className="h-[400px]">
                  <ChartContainer title="Monthly Average Demand" className="h-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={monthlyData}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                        <XAxis dataKey="name" stroke="#64748b" fontSize={11} tickMargin={10} />
                        <YAxis stroke="#64748b" fontSize={11} />
                        <Tooltip 
                           cursor={{fill: '#f1f5f9'}}
                           contentStyle={{ backgroundColor: '#fff', borderRadius: '8px', border: '1px solid #e2e8f0' }}
                           formatter={(value: number) => [value.toFixed(2), 'MW']}
                        />
                        <Legend />
                        <Bar dataKey="actual" name="Actual" fill="#3b82f6" radius={[4, 4, 0, 0]} />
                        <Bar dataKey="predicted" name="Predicted" fill="#f59e0b" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </ChartContainer>
                </div>

                {/* Weekly Aggregation */}
                <div className="h-[400px]">
                  <ChartContainer title="Weekly Trend (Last 12 Months)" className="h-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={weeklyData}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                        <XAxis dataKey="name" hide />
                        <YAxis stroke="#64748b" fontSize={11} domain={['auto', 'auto']} />
                        <Tooltip 
                           contentStyle={{ backgroundColor: '#fff', borderRadius: '8px', border: '1px solid #e2e8f0' }}
                           formatter={(value: number) => [value.toFixed(2), 'MW']}
                           labelFormatter={(label) => `Week: ${label}`}
                        />
                        <Legend />
                        <Line type="monotone" dataKey="actual" name="Actual" stroke="#3b82f6" strokeWidth={2} dot={false} />
                        <Line type="monotone" dataKey="predicted" name="Predicted" stroke="#f59e0b" strokeWidth={2} dot={false} />
                      </LineChart>
                    </ResponsiveContainer>
                  </ChartContainer>
                </div>
              </div>

            </div>
          )}

          {/* Empty State */}
          {state !== AppState.PREDICTING && state !== AppState.TRAINING && (
             <div className="text-center py-20 bg-white rounded-xl border border-dashed border-slate-300">
                <div className="bg-slate-100 w-16 h-16 rounded-full flex items-center justify-center mx-auto mb-4">
                  <BarChart3 className="w-8 h-8 text-slate-400" />
                </div>
                <h3 className="text-lg font-medium text-slate-900">Ready to Forecast</h3>
                <p className="text-slate-500 mt-1">Upload your CSV file above to begin the training process.</p>
             </div>
          )}
        </div>
      </main>
    </div>
  );
};

export default App;
export enum JobLevel {
  INTERN = 'Intern',
  JOB1 = 'JOB1',
  JOB2 = 'JOB2',
  JOB3 = 'JOB3',
  JOB4 = 'JOB4',
  JOB5 = 'JOB5',
  JOB6 = 'JOB6',
  JOB7 = 'JOB7',
  JOB8 = 'JOB8',
  JOB9 = 'JOB9',
  JOB10 = 'JOB10',
}

export interface Job {
  id: string;
  level: JobLevel;
  deposit: number;
  dailyTasks: number;
  eachOrder: number;
  color: string;
  bgColor: string;
}

export interface Investment {
  id: string;
  name: string;
  term: number;
  dailyProfit: number;
  minDeposit: number;
  maxDeposit: number;
  color: string;
}

export const JOBS: Job[] = [
  { id: '0', level: JobLevel.INTERN, deposit: 0, dailyTasks: 5, eachOrder: 6.4, color: 'text-amber-900', bgColor: 'bg-amber-50' },
  { id: '1', level: JobLevel.JOB1, deposit: 800, dailyTasks: 5, eachOrder: 6.4, color: 'text-orange-900', bgColor: 'bg-orange-50' },
  { id: '2', level: JobLevel.JOB2, deposit: 2500, dailyTasks: 10, eachOrder: 10, color: 'text-blue-900', bgColor: 'bg-blue-50' },
  { id: '3', level: JobLevel.JOB3, deposit: 6500, dailyTasks: 20, eachOrder: 13, color: 'text-emerald-900', bgColor: 'bg-emerald-50' },
  { id: '4', level: JobLevel.JOB4, deposit: 17500, dailyTasks: 35, eachOrder: 20, color: 'text-rose-900', bgColor: 'bg-rose-50' },
  { id: '5', level: JobLevel.JOB5, deposit: 32000, dailyTasks: 50, eachOrder: 25.6, color: 'text-sky-900', bgColor: 'bg-sky-50' },
  { id: '6', level: JobLevel.JOB6, deposit: 67000, dailyTasks: 100, eachOrder: 26.8, color: 'text-purple-900', bgColor: 'bg-purple-50' },
  { id: '7', level: JobLevel.JOB7, deposit: 90000, dailyTasks: 150, eachOrder: 24, color: 'text-indigo-900', bgColor: 'bg-indigo-50' },
  { id: '8', level: JobLevel.JOB8, deposit: 150000, dailyTasks: 200, eachOrder: 30, color: 'text-fuchsia-900', bgColor: 'bg-fuchsia-50' },
  { id: '9', level: JobLevel.JOB9, deposit: 500000, dailyTasks: 400, eachOrder: 50, color: 'text-pink-900', bgColor: 'bg-pink-50' },
  { id: '10', level: JobLevel.JOB10, deposit: 1000000, dailyTasks: 500, eachOrder: 80, color: 'text-amber-900', bgColor: 'bg-amber-100' },
];

export const LEVEL_UPGRADE_BONUS_PERCENT = 0.15;

export function getLevelUpgradeBonus(deposit: number): number {
  const safeDeposit = Number(deposit) || 0;
  if (safeDeposit <= 0) return 0;
  return Math.round(safeDeposit * LEVEL_UPGRADE_BONUS_PERCENT);
}

export interface PositionRule {
  position: string;
  teamSize: string;
  monthlySalary: number;
}

export const POSITION_RULES: PositionRule[] = [
  { position: 'Internship Assistant', teamSize: '15 regular users', monthlySalary: 1500 },
  { position: 'Official Assistant', teamSize: '25 regular users', monthlySalary: 2400 },
  { position: 'Formal Supervisor', teamSize: '75 regular users', monthlySalary: 5000 },
  { position: 'Marketing Manager', teamSize: '150 regular users', monthlySalary: 12000 },
  { position: 'Regional Manager', teamSize: '250 regular users', monthlySalary: 30000 },
  { position: 'Marketing Director', teamSize: '500 regular users', monthlySalary: 70000 },
  { position: 'Company Partner', teamSize: '1000 regular users', monthlySalary: 150000 },
];

export interface CommissionRule {
  level: string;
  ratio: string;
  level1: number | string;
  level2: number | string;
  level3: number | string;
}

export const UP_LEVEL_RULES: CommissionRule[] = [
  { level: 'JOB1', ratio: '12%', level1: 96, level2: 0, level3: 0 },
  { level: 'JOB2', ratio: '12%', level1: 300, level2: 0, level3: 0 },
  { level: 'JOB3', ratio: '12%', level1: 780, level2: 0, level3: 0 },
  { level: 'JOB4', ratio: '12%', level1: 2100, level2: 0, level3: 0 },
  { level: 'JOB5', ratio: '12%', level1: 3840, level2: 0, level3: 0 },
  { level: 'JOB6', ratio: '12%', level1: 8040, level2: 0, level3: 0 },
  { level: 'JOB7', ratio: '12%', level1: 10800, level2: 0, level3: 0 },
  { level: 'JOB8', ratio: '12%', level1: 18000, level2: 0, level3: 0 },
  { level: 'JOB9', ratio: '12%', level1: 60000, level2: 0, level3: 0 },
  { level: 'JOB10', ratio: '12%', level1: 120000, level2: 0, level3: 0 },
];

export const TASK_RULES: CommissionRule[] = [
  { level: 'JOB1', ratio: '5%-3%-1%', level1: 1.6, level2: 0.96, level3: 0.32 },
  { level: 'JOB2', ratio: '5%-3%-1%', level1: 5, level2: 3, level3: 1 },
  { level: 'JOB3', ratio: '5%-3%-1%', level1: 13, level2: 7.8, level3: 2.6 },
  { level: 'JOB4', ratio: '5%-3%-1%', level1: 35, level2: 21, level3: 7 },
  { level: 'JOB5', ratio: '5%-3%-1%', level1: 64, level2: 38.4, level3: 12.8 },
  { level: 'JOB6', ratio: '5%-3%-1%', level1: 134, level2: 80.4, level3: 26.8 },
  { level: 'JOB7', ratio: '5%-3%-1%', level1: 180, level2: 108, level3: 36 },
  { level: 'JOB8', ratio: '5%-3%-1%', level1: 300, level2: 180, level3: 60 },
  { level: 'JOB9', ratio: '5%-3%-1%', level1: 1000, level2: 600, level3: 200 },
  { level: 'JOB10', ratio: '5%-3%-1%', level1: 2000, level2: 1200, level3: 400 },
];

export const INVESTMENTS: Investment[] = [
  { id: '1', name: 'Wealth Fund 1', term: 7, dailyProfit: 1.4, minDeposit: 200, maxDeposit: 10000, color: 'bg-slate-900' },
  { id: '2', name: 'Wealth Fund 2', term: 15, dailyProfit: 1.85, minDeposit: 200, maxDeposit: 50000, color: 'bg-blue-600' },
  { id: '3', name: 'Wealth Fund 3', term: 30, dailyProfit: 2.5, minDeposit: 500, maxDeposit: 100000, color: 'bg-slate-800' },
  { id: '4', name: 'Wealth Fund 4', term: 60, dailyProfit: 3.2, minDeposit: 1000, maxDeposit: 200000, color: 'bg-blue-500' },
  { id: '5', name: 'Wealth Fund 5', term: 120, dailyProfit: 4.0, minDeposit: 2000, maxDeposit: 350000, color: 'bg-indigo-900' },
  { id: '6', name: 'Wealth Fund 6', term: 180, dailyProfit: 4.8, minDeposit: 5000, maxDeposit: 500000, color: 'bg-blue-700' },
  { id: '7', name: 'Wealth Fund 7', term: 260, dailyProfit: 5.5, minDeposit: 10000, maxDeposit: 750000, color: 'bg-slate-700' },
  { id: '8', name: 'Wealth Fund 8', term: 365, dailyProfit: 6.5, minDeposit: 20000, maxDeposit: 1000000, color: 'bg-indigo-600' },
];

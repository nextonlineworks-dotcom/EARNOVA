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
  color: string;
}

export const JOBS: Job[] = [
  { id: '0', level: JobLevel.INTERN, deposit: 0, dailyTasks: 5, eachOrder: 22, color: 'text-amber-900', bgColor: 'bg-amber-50' },
  { id: '1', level: JobLevel.JOB1, deposit: 800, dailyTasks: 5, eachOrder: 8, color: 'text-orange-900', bgColor: 'bg-orange-50' },
  { id: '2', level: JobLevel.JOB2, deposit: 2500, dailyTasks: 10, eachOrder: 12.5, color: 'text-blue-900', bgColor: 'bg-blue-50' },
  { id: '3', level: JobLevel.JOB3, deposit: 5000, dailyTasks: 20, eachOrder: 12.5, color: 'text-emerald-900', bgColor: 'bg-emerald-50' },
  { id: '4', level: JobLevel.JOB4, deposit: 10000, dailyTasks: 40, eachOrder: 12.5, color: 'text-rose-900', bgColor: 'bg-rose-50' },
  { id: '5', level: JobLevel.JOB5, deposit: 17500, dailyTasks: 50, eachOrder: 17.5, color: 'text-sky-900', bgColor: 'bg-sky-50' },
  { id: '6', level: JobLevel.JOB6, deposit: 35000, dailyTasks: 70, eachOrder: 25, color: 'text-purple-900', bgColor: 'bg-purple-50' },
  { id: '7', level: JobLevel.JOB7, deposit: 90000, dailyTasks: 150, eachOrder: 30, color: 'text-indigo-900', bgColor: 'bg-indigo-50' },
  { id: '8', level: JobLevel.JOB8, deposit: 150000, dailyTasks: 200, eachOrder: 37.5, color: 'text-fuchsia-900', bgColor: 'bg-fuchsia-50' },
  { id: '9', level: JobLevel.JOB9, deposit: 500000, dailyTasks: 400, eachOrder: 62.5, color: 'text-pink-900', bgColor: 'bg-pink-50' },
  { id: '10', level: JobLevel.JOB10, deposit: 1000000, dailyTasks: 500, eachOrder: 100, color: 'text-amber-900', bgColor: 'bg-amber-100' },
];

export interface PositionRule {
  position: string;
  teamSize: string;
  monthlySalary: number;
}

export const POSITION_RULES: PositionRule[] = [
  { position: 'Internship Assistant', teamSize: '15 direct reports', monthlySalary: 1500 },
  { position: 'Official Assistant', teamSize: '25 direct reports', monthlySalary: 2400 },
  { position: 'Formal Supervisor', teamSize: '25-150-person team', monthlySalary: 5000 },
  { position: 'Marketing Manager', teamSize: '25-500-person team', monthlySalary: 12000 },
  { position: 'Regional Manager', teamSize: '25-1500-person team', monthlySalary: 30000 },
  { position: 'Marketing Director', teamSize: '25-3500-person team', monthlySalary: 70000 },
  { position: 'Company Partner', teamSize: '25-7000-person team', monthlySalary: 150000 },
];

export interface CommissionRule {
  level: string;
  ratio: string;
  level1: number | string;
  level2: number | string;
  level3: number | string;
}

export const UP_LEVEL_RULES: CommissionRule[] = [
  { level: 'JOB1', ratio: '10%', level1: 80, level2: 0, level3: 0 },
  { level: 'JOB2', ratio: '10%', level1: 250, level2: 0, level3: 0 },
  { level: 'JOB3', ratio: '10%', level1: 500, level2: 0, level3: 0 },
  { level: 'JOB4', ratio: '10%', level1: 1000, level2: 0, level3: 0 },
  { level: 'JOB5', ratio: '10%', level1: 1750, level2: 0, level3: 0 },
  { level: 'JOB6', ratio: '10%', level1: 3500, level2: 0, level3: 0 },
  { level: 'JOB7', ratio: '10%', level1: 9000, level2: 0, level3: 0 },
  { level: 'JOB8', ratio: '10%', level1: 15000, level2: 0, level3: 0 },
  { level: 'JOB9', ratio: '10%', level1: 50000, level2: 0, level3: 0 },
  { level: 'JOB10', ratio: '10%', level1: 100000, level2: 0, level3: 0 },
];

export const TASK_RULES: CommissionRule[] = [
  { level: 'JOB1', ratio: '5%-3%-1%', level1: 2, level2: 1.2, level3: 0.4 },
  { level: 'JOB2', ratio: '5%-3%-1%', level1: 6.25, level2: 3.75, level3: 1.25 },
  { level: 'JOB3', ratio: '5%-3%-1%', level1: 12.5, level2: 7.5, level3: 2.5 },
  { level: 'JOB4', ratio: '5%-3%-1%', level1: 25, level2: 15, level3: 5 },
  { level: 'JOB5', ratio: '5%-3%-1%', level1: 43.75, level2: 26.25, level3: 8.75 },
  { level: 'JOB6', ratio: '5%-3%-1%', level1: 87.5, level2: 52.5, level3: 17.5 },
  { level: 'JOB7', ratio: '5%-3%-1%', level1: 225, level2: 135, level3: 45 },
  { level: 'JOB8', ratio: '5%-3%-1%', level1: 375, level2: 225, level3: 75 },
  { level: 'JOB9', ratio: '5%-3%-1%', level1: 1250, level2: 750, level3: 250 },
  { level: 'JOB10', ratio: '5%-3%-1%', level1: 2500, level2: 1500, level3: 500 },
];

export const INVESTMENTS: Investment[] = [
  { id: '1', name: 'Wealth Fund 1', term: 7, dailyProfit: 1.5, minDeposit: 1000, color: 'bg-slate-900' },
  { id: '2', name: 'Wealth Fund 2', term: 14, dailyProfit: 3.0, minDeposit: 1000, color: 'bg-blue-600' },
  { id: '3', name: 'Wealth Fund 3', term: 28, dailyProfit: 4.5, minDeposit: 1000, color: 'bg-slate-800' },
  { id: '4', name: 'Wealth Fund 4', term: 56, dailyProfit: 6.0, minDeposit: 1000, color: 'bg-blue-500' },
  { id: '5', name: 'Wealth Fund 5', term: 112, dailyProfit: 7.5, minDeposit: 1000, color: 'bg-indigo-900' },
  { id: '6', name: 'Wealth Fund 6', term: 224, dailyProfit: 9.0, minDeposit: 1000, color: 'bg-blue-700' },
  { id: '7', name: 'Wealth Fund 7', term: 448, dailyProfit: 10.5, minDeposit: 1000, color: 'bg-slate-700' },
  { id: '8', name: 'Wealth Fund 8', term: 896, dailyProfit: 12.0, minDeposit: 1000, color: 'bg-indigo-600' },
  { id: '9', name: 'Wealth Fund 9', term: 1792, dailyProfit: 13.5, minDeposit: 1000, color: 'bg-slate-900' },
  { id: '10', name: 'Wealth Fund 10', term: 3584, dailyProfit: 15.0, minDeposit: 1000, color: 'bg-blue-600' },
];

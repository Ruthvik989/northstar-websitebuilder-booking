export interface BookingDraft {
  name: string;
  email: string;
  phoneCountryCode: string;
  phone: string;
  company: string;
  clientType: string;
  services: string[];
  budget: string;
  customBudget: string;
  timeline: string;
  brief: string;
  date: string;
  time: string;
  _gotcha: string;
}

export interface BudgetPreset {
  label: string;
  min: number | null;
  max: number | null;
}

export const initialDraft: BookingDraft = {
  name: '',
  email: '',
  phoneCountryCode: '+91',
  phone: '',
  company: '',
  clientType: '',
  services: [],
  budget: '',
  customBudget: '',
  timeline: '',
  brief: '',
  date: '',
  time: '',
  _gotcha: '',
};

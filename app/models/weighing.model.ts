import Plan  from "./plan.model";

export default interface IWeighing {
  id: number;
  plan: Plan;  
  status: number;
  firstWeight: number;
  secondWeight: number;
  weighingDate: Date;
  lastTransactionDate: Date;  
  syncRef: number;  
  notes: string;
}
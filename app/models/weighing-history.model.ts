import User from "./user.model";

export default interface IWeighingHistory {
  id: number;
  weighing: number;
  firstWeight: number;
  secondWeight: number;
  secondWeightDate: Date;
  netWeight: number;
  notes: string;
  user: User;
  isManual: boolean;
}

import Plan  from "./plan.model";
import Weighbridge  from "./weighbridge.model";
import VehicleEntrance  from "./vehicle-entrance.model";

export default interface IWeighing {
  id: number;
  plan: Plan;  
  vehicleEntrance: VehicleEntrance;
  firstWeight: number;
  firstWeighDate: Date;  
  secondWeighbridge: Weighbridge;
  secondWeight: number;
  secondWeightDate: Date;  
  lastTransactionDate: Date;  
  notes: string;  
  syncRef: number;  
}
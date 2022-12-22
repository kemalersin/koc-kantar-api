import VehicleEntrance  from "./vehicle-entrance.model";

export default interface IExternalWeighing {
  id: number;
  weighingNr: string;
  client: string;  
  item: string;
  amount: number;    
  vehicleEntrance: VehicleEntrance;
  firstWeight: number;
  firstWeightDate: Date;  
  secondWeight: number;
  secondWeightDate: Date; 
  lastTransactionDate: Date;    
  notes: string;
}
import Client from "../models/client.model";
import VehicleEntrance from "../models/vehicle-entrances.model";

export default interface IPlan {
    id: number;
    planNr: string;
    planType: number;
    planDate: Date;
    status: number;
    approveDate: Date;
    lastTransactionDate: Date;
    client: Client;
    vehicleEntrance: VehicleEntrance;    
    notes: string;
  }
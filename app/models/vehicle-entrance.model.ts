import Carrier from "./carrier.model";
import Vehicle from "./vehicle.model";
import Driver from "./driver.model";
import Weighbridge from "./weighbridge.model";

export default interface IVehicleEntrance {
    id: number;
    carrier: Carrier;
    vehicle: Vehicle;
    driver: Driver;
    weighbridge: Weighbridge;
    status: number;    
    entranceDate: Date;
    approveDate: Date;
    lastTransactionDate: Date;  
    hasMail: boolean;  
    hold: boolean;
    notes: String;
}

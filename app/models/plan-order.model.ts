import Client from "../models/client.model";
import Item from "../models/item.model";
import Warehouse from "../models/warehouse.model";

export default interface IPlanOrder {
    id: number;
    orderNr: string;
    client: Client;
    item: Item;
    lot: string;
    itemType: number;  
    warehouse: Warehouse;    
    orderAmount: number;
    shippedAmount: number;
    remAmount: number;    
    planAmount: number;  
    planBundleWeight: number;
    planBundleCount: number;
    realAmount: number;
    realBundleCount: number;    
    realBundleWeight: number;      
    originalAmount: number;
    originalBundleCount: number;  
    originalBundleWeight: number; 
    condition: number;
    createInWeighing: boolean;
    deleteInWeighing: boolean;
  }
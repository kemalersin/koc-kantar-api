import Client from "../models/client.model";
import Warehouse from "../models/warehouse.model";
import Item from "../models/item.model";

export default interface IOrder {
    id: number;    
    orderNr: string;
    docNr: string;    
    orderDate: Date;
    client: Client;
    warehouse: Warehouse;    
    item: Item;
    lot: string;    
    itemType: number;
    orderAmount: number;    
    shippedAmount: number;    
    remAmount: number;        
    orderBundleCount: number;    
    orderBundleWeight: number;            
    price: number;
    total: number;
    planAmount: number;      
    planBundleCount: number;       
    planBundleWeight: number;    
    cancelled: boolean;
    closed: boolean;   
  }
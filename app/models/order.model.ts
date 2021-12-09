import Client from "../models/client.model";
import Warehouse from "../models/warehouse.model";
import Item from "../models/item.model";

export default interface IOrder {
    id: number;    
    orderNr: string;
    orderDate: Date;
    client: Client;
    warehouse: Warehouse;    
    item: Item;
    orderAmount: number;
    shippedAmount: number;    
    orderBundleCount: number;    
    orderBundleWeight: number;            
    price: number;
    total: number;
    planAmount: number;      
    planBundleCount: number;       
    planBundleWeight: number;    
    lot: string;
    cancelled: boolean;
    closed: boolean;   
  }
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
    amount: number;
    shippedAmount: number;    
    remAmount: number;     
    price: number;
    total: number;
    bundleWeight: number;
    bundleCount: number;
    lot: string;
    cancelled: boolean;
    closed: boolean;   
  }
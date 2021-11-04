import Client from "../models/client.model";
import Item from "../models/item.model";

export default interface IOrder {
    id: number;    
    orderNr: string;
    orderDate: Date;
    client: Client;    
    item: Item;
    amount: number;
    shippedAmount: number;    
    remAmount: number;     
    price: number;
    total: number;
    bundleWeight: number;
    bundleCount: number;
    cancelled: boolean;
    closed: boolean;   
  }
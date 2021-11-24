import Item from "../models/item.model";
import Warehouse from "../models/warehouse.model";

export default interface IPlanOrder {
    id: number;
    orderNr: string;
    item: Item;   
    lot: string;
    remAmount: number;
    orderAmount: number;
    bundleWeight: number;
    bundleCount: number;
    warehouse: Warehouse;
  }
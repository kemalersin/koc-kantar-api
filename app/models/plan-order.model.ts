import Item from "../models/item.model";

export default interface IPlanOrder {
    id: number;
    orderNr: string;
    item: Item;   
    remAmount: number;
    orderAmount: number;
    bundleWeight: number;
    bundleCount: number;
  }
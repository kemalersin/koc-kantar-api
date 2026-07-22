import IPlanOrderLot from "./plan-order-lot.model";

export default interface IItem {
  id: string;
  code: string;
  name: string;
  variantRef?: number;
  tracked: boolean;
  lots?: IPlanOrderLot[];
}
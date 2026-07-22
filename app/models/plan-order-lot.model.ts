import ISerilot from "./serilot.model";

export default interface IPlanOrderLot {
  serilot: ISerilot;
  remAmount: number;
  remUnitAmount: number;
}

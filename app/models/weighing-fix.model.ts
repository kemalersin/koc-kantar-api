export default interface IWeighingFix {
  id: number;
  orderNr: string;
  dispatchNr: string;
  dispatchDate: Date;
  lastTransactionDate: Date;
  clientName: string;
  itemCode: string;
  itemName: string;
  ficheType: number;
  dispatchWeight: number;
  selfWeight: number;
  customsWeight: number;
}
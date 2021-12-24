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
  selfWeight: number;
  selfBundleCount: number;
  dispatchWeight: number;
  dispatchBundleCount: number;  
  customsWeight: number;
  customsBundleCount: number;
}
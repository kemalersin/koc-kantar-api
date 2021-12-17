export default interface IOrderFix {
  id: number;
  orderNr: string;
  docNr: string;  
  orderDate: Date;  
  ficheType: number;  
  clientName: string;
  itemCode: string;
  itemName: string;
  itemType?: string;     
  amount: number;
  bundleCount: number;
  bundleWeight: number;
}
export default interface ISerilot {
  slRef: number;
  slCode: string;
  slName: string;
  sltRef: number;
  stFicheRef: number;
  stTransRef: number;
  remUnitAmount: number;
  lineUnit: number;
  lineUnitCode: string;
  remAmount: number;
  mainUnit: number;
  mainUnitCode: string;
  uInfo1: number;
  uInfo2: number;
  variantRef?: number;
  variantCode?: string;
  variantName?: string;
}

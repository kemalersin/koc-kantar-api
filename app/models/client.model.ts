export default interface IClient {
  id: number;
  code: string;
  name: string;
  city: string;
  country: string;
  taxNr: string;
  currency: {
    code: string;
    name: string;
    symbol: string;
  };
  speCode: string;
}
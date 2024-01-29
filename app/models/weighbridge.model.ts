export default interface IWeighbridge {
    id: number;
    name: string;
    description: string;
    phoneNr1: string;
    phoneNr2: string;    
    address: string;    
    dispatchPrefix: string;    
    weighingTolerance: number;
    orderTolerance: number;    
    connectKey: string;
  }
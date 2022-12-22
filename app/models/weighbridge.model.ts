export default interface IWeighbridge {
    id: number;
    name: string;
    description: string;
    dispatchPrefix: string;
    weighingTolerance: number;
    orderTolerance: number;    
    connectKey: string;
  }
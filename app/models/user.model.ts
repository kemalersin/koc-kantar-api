import Firm from './firm.model';

export default interface IUser {  
    id: number;  
    username: string;
    password: string;    
    salt: string;    
    email: string;
    role: string;      
    name?: string;  
    firm?: Firm;
    firms?: string;
    weighbridges?: string;
    inactive?: boolean;
    canSeePrices?: boolean;
  }
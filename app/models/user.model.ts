export default interface IUser {  
    id: number;  
    username: string;
    password: string;    
    salt: string;    
    email: string;
    role: string;      
    name?: string;  
    weighbridges?: string;
    inactive?: boolean;
    canSeePrices?: boolean;
    firmNr?: string;
    periodNr?: string;
  }
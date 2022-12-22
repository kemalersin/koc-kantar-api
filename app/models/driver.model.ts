export default interface IDriver {
    id: number;
    driverNr: string;
    name: string;
    tckNr: string;    
    isForeign: boolean;    
    docNr: string;     
    docBeginDate: Date;         
    docEndDate: Date;             
    class: string;     
    phoneNr: string;     
    bloodType: string;     
    notes: string;     
}

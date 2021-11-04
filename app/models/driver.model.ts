export default interface IDriver {
    id: number;
    driverNr: string;
    name: string;
    tckNr: string;    
    docNr: string;     
    docBeginDate: Date;         
    docEndDate: Date;             
    class: string;     
    bloodType: string;     
    notes: string;     
}

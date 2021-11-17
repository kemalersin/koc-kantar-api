import User from "./user.model";

export default interface ILog {
    id: number;
    user: User;
    date: Date;
    operation: string;
    notes: string;
  }
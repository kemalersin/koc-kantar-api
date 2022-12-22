export enum Role {
  Admin = "admin",
  Planner = "planner",
  Weigher = "weigher",
  Doorman = "doorman",
}

export enum VehicleStatus {
  Pending = 1,
  Approved = 2,
  Used = 3,
}

export enum PlanStatus {
  Pending = 1,
  Approved = 2,
  Used = 3,
}

export enum WeighingStatus {
  InWeighing = 1,
  Dispatched = 2,
  NonDispatched = 3,
}

export enum FixStatus {
  Fixed = 1,
  NonFixed = 2,
  Equals = 3,
  NonEquals = 4  
}

export enum RemStatus {
  Exists = 1,
  NonExists = 2,
}

export enum ItemType {
  Contract = 1,
  Commercial = 2,
  OwnProduct = 3
}

export enum PlanType {
  Domestic = 1,
  DomesticProduct = 11,  
  ExportRegistered = 2,
  Export = 3,
  UsdInvoice = 4,
  Purchase = 101,
  Transfer = 102
}

export enum LogOperationType {
  Create = 1,
  Update = 2,
  Delete = 3,
  Split = 4,
  Call = 101
}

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

export enum RemStatus {
  Exists = 1,
  NonExists = 2,
}

export enum PlanType {
  Sales = 1,
  Purchase = 2,
}

export enum LogOperationType {
  Create = 1,
  Update = 2,
  Delete = 3,
  Split = 4,
}

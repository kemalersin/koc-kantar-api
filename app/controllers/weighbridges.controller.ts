import { Request, Response, Next } from "restify";
import restifyErrors from "restify-errors";

import {
  getRecords,
  getRecord,
  createRecord,
  updateRecord,
  deleteRecord,
} from "../helpers";

import app from "../app";
import config from "../config";

const baseTable = "Tbl_WB_Weighbridges";
const baseFields =
  "id, name, description, ISNULL(tolerance, 0) AS tolerance, connectKey";

export function setWeight() {
  return (req: Request, res: Response, next: Next) => {
    const connectKey = req.body?.connectKey;
    const weight: number = +req.body?.weight;

    if (!(connectKey && weight)) {
      next(new restifyErrors.NotAcceptableError());
      return;
    }

    app.io.sockets.in(connectKey).emit("weight", weight);
    res.send();
  };
}

export function query() {
  return getRecords(
    baseTable,
    baseTable,
    baseFields,
    { over: "id", orderBy: "name" },
    (req: Request) => {
      if (req.query.q) {
        return `
          name LIKE '%${req.query.q}%' OR
          description LIKE '%${req.query.q}%'       
        `;
      }
    }
  );
}

export function detail() {
  return getRecord(baseTable, baseFields);
}

export function insert() {
  return createRecord(baseTable, baseFields, "name");
}

export function update() {
  return updateRecord(baseTable, baseFields);
}

export function remove() {
  return deleteRecord(baseTable);
}

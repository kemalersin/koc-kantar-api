import { Request, Response, Next } from "restify";
import restifyErrors from "restify-errors";

import config from "../config";

import {
  getRecords,
  getRecord,
  createRecord,
  updateRecord,
  deleteRecord,
  getWeighbridgeFilter,
} from "../helpers";

import app from "../app";

const baseTable = "Tbl_WB_Weighbridges";
const baseFields =
  "id, name, description, dispatchPrefix, phoneNr1, phoneNr2, address, " +
  "ISNULL(weighingTolerance, 0) AS weighingTolerance, ISNULL(orderTolerance, 0) AS orderTolerance, " +
  "connectKey";

export function setWeight() {
  return (req: Request, res: Response, next: Next) => {
    const connectKey = req.body?.connectKey;
    const weight: number = +req.body?.weight;

    if (!connectKey) {
      next(new restifyErrors.NotAcceptableError());
      return;
    }

    config.sql
      .query(
        `
          SELECT
            id
          FROM
            Tbl_WB_Weighbridges
          WHERE
            connectKey='${connectKey}'
        `
      )
      .then((data: any) => {
        if (data && data.recordset[0]) {
          app.io.sockets
            .in(`weighbridge_${data.recordset[0].id}`)
            .emit("weight", weight);
        }
      });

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
      var filter = getWeighbridgeFilter(req.user, "id");

      if (req.query.q) {
        filter = `
          ${filter} AND (
            name LIKE '%${req.query.q}%' OR
            description LIKE '%${req.query.q}%'
          )       
        `;
      }

      return filter;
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

import { Request } from "restify";
import { getRecords } from "../helpers";

const baseTable = "L_CAPIWHOUSE";

const baseFields = `
  NR AS id,
  NAME AS name
`;

const condition = "FIRMNR={FFF}";

export function query() {
  return getRecords(
    baseTable,
    baseTable,
    baseFields,
    { over: "NR", orderBy: "id" },
    (req: Request) => {
      var filter = condition;

      if (req.query.q) {
        filter = `
          ${filter} AND
          NAME LIKE '%${req.query.q}%'           
        `;
      }

      return filter;
    }
  );
}

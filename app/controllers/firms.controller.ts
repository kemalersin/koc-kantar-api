import { get } from "lodash";
import { Request } from "restify";

import { Role } from "../constants";
import { getRecords } from "../helpers";

const baseTable = "L_CAPIFIRM";

const baseFields = `
  LOGICALREF AS id,
  NR AS nr,
  NAME AS name
`;

export function query() {
  return getRecords(
    baseTable,
    baseTable,
    baseFields,
    { over: "NR", orderBy: "id" },
    (req: Request) => {
      var filter = `'${get(req, "user.role")}'='${Role.Admin}' OR NR IN (${get(
        req,
        "user.firms"
      )})`;

      if (req.query.q) {
        filter = `
          (
            ${filter}
          ) AND
          CAST(NR AS varchar(3)) LIKE '%${req.query.q}%' OR
          NAME LIKE '%${req.query.q}%'           
        `;
      }

      return filter;
    }
  );
}

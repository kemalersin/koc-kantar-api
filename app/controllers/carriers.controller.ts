import { Request } from "restify";
import { getRecords } from "../helpers";

const baseTable = "L_SHPAGENT";

const baseFields = `
  LOGICALREF AS id,
  CODE AS code,
  TITLE AS name
`;

export function query() {
  return getRecords(
    baseTable,
    baseTable,
    baseFields,
    { over: "CODE", orderBy: "code" },
    (req: Request) => {
      if (req.query.q) {
        return `
          CODE LIKE '%${req.query.q}%' OR
          TITLE LIKE '%${req.query.q}%'           
        `;
      }
    }
  );
}

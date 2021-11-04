import { Request } from "restify";

import { getRecords } from "../helpers";

const baseTable = `LG_{FFF}_CLCARD AS CL`;

const tables = `
  ${baseTable}
  LEFT OUTER JOIN
    LV_{FFF}_{DD}_GNTOTCL ON
      CARDREF=CL.LOGICALREF AND TOTTYP=1  
`;

const fields = `
  CL.LOGICALREF AS id,
  CODE AS code,
  DEFINITION_ AS name,
  TAXNR AS taxNr,
  CITY AS city,
  COUNTRY AS country,
  ISNULL(DEBIT - CREDIT, 0) AS balance
`;

const condition = `
  CARDTYPE<>22 AND
  ACTIVE=0  
`;

const sort = {
  over: "CODE",
  orderBy: "code",
};

export function query() {
  return getRecords(baseTable, tables, fields, sort, (req: Request) => {
    var filter = condition;

    if (req.query.q) {
      filter = `
        ${filter} AND (
          CODE LIKE '%${req.query.q}%' OR
          DEFINITION_ LIKE '%${req.query.q}%' OR
          TAXNR LIKE '%${req.query.q}%' OR  
          CITY LIKE '%${req.query.q}%' OR                   
          COUNTRY LIKE '%${req.query.q}%'           
        )
      `;
    }

    return filter;
  });
}
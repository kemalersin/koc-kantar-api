import { Request } from "restify";

import { upperFirst } from "lodash";

import {
  getRecords,
  setFirmAndPeriod
} from "../helpers";

import { LogOperationType } from "../constants";

const baseTable = "Tbl_WB_Logs AS Log";

const tables = `
  ${baseTable},
  Tbl_WB_Users AS [User]
`;

const baseFields = `
    Log.id AS id,
    Log.date AS date,
    Log.notes AS notes,    
    [User].username AS [user.username],
    (
      CASE Log.operation
        WHEN ${LogOperationType.Create} THEN 'Ekleme'
        WHEN ${LogOperationType.Update} THEN 'Değiştirme'
        WHEN ${LogOperationType.Delete} THEN 'Silme'
        WHEN ${LogOperationType.Call} THEN 'Çağırma'        
        ELSE 'Bölme'
      END
    ) AS operation
`;

const condition = `
  [User].id=Log.[user]
`;

const sort = {
  over: "Log.id desc",
  orderBy: "date",
  order: "desc"
}

export function query() {
  return getRecords(
    baseTable,
    tables,
    baseFields,
    sort,
    (req: Request) => {
      const tableNameWithoutFirmInfo = `Tbl_WB_${upperFirst(req.params.tableName)}`
      const tableNameWithFirmInfo = setFirmAndPeriod(req, `Tbl_WB_{FFF}_{DD}_${upperFirst(req.params.tableName)}`);

      return `
        ${condition} AND
        Log.record='${req.params.record}' AND
        (
          Log.tableName='${tableNameWithoutFirmInfo}' OR
          Log.tableName='${tableNameWithFirmInfo}'
        )        
      `;
    }
  );
}
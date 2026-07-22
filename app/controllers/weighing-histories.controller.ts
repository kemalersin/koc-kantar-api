import { Request } from "restify";

import config from "../config";
import { deepen, getRecords, getWeighbridgeFilter, setFirmAndPeriod } from "../helpers";
import { transform } from "lodash";

const historyFields = `
  WeighingHistory.id AS id,
  WeighingHistory.weighing AS weighing,
  WeighingHistory.firstWeight AS firstWeight,
  WeighingHistory.secondWeight AS secondWeight,
  WeighingHistory.secondWeightDate AS secondWeightDate,
  ABS(WeighingHistory.secondWeight-WeighingHistory.firstWeight) AS netWeight,
  WeighingHistory.notes AS notes,
  CAST(ISNULL(WeighingHistory.isManual, 0) AS bit) AS isManual,
  [User].id AS [user.id],
  [User].username AS [user.username]
`;

const baseTable = "Tbl_WB_{FFF}_{DD}_WeighingHistories AS WeighingHistory";

const tables = `
  ${baseTable}
  LEFT OUTER JOIN
    Tbl_WB_{FFF}_{DD}_Weighings AS Weighing ON Weighing.id=WeighingHistory.weighing
  LEFT OUTER JOIN
    Tbl_WB_VehicleEntrances AS VehicleEntrance ON VehicleEntrance.id=Weighing.vehicleEntrance
  LEFT OUTER JOIN
    Tbl_WB_Weighbridges AS Weighbridge ON Weighbridge.id=VehicleEntrance.weighbridge
  LEFT OUTER JOIN
    Tbl_WB_Users AS [User] ON [User].id=WeighingHistory.[user]
`;

const baseFields = historyFields;
const sort = {
  over: "WeighingHistory.id desc",
  orderBy: "secondWeightDate",
  order: "desc",
};

export async function getWeighingHistories(req: Request, weighingId: number) {
  const tables = setFirmAndPeriod(
    req,
    `
      Tbl_WB_{FFF}_{DD}_WeighingHistories AS WeighingHistory
      LEFT OUTER JOIN
        Tbl_WB_Users AS [User] ON [User].id=WeighingHistory.[user]
    `
  );

  const result = await config.sql.query(`
    SELECT
      ${historyFields}
    FROM
      ${tables}
    WHERE
      WeighingHistory.weighing=${weighingId}
    ORDER BY
      WeighingHistory.secondWeightDate DESC
  `);

  return transform(
    result.recordset,
    (histories: any[], value: any) => {
      histories.push(deepen(value));
      return histories;
    },
    []
  );
}

export function query() {
  return getRecords(baseTable, tables, baseFields, sort, (req: Request) => {
    const filter = getWeighbridgeFilter(req.user, "Weighbridge.id");

    return `
      ${filter} AND
      WeighingHistory.weighing=${req.params.weighingId}
    `;
  });
}

import i18n from "i18n";
import moment from "moment";
import { Request, Response, Next } from "restify";
import restifyErrors from "restify-errors";

import { LogOperationType, PlanStatus, VehicleStatus } from "../constants";

import { buildSearchInfo, getSQLDate, getWeighbridgeFilter } from "../helpers";

import config from "../config";

import {
  setLog,
  getRecords,
  createRecord,
  updateRecord,
  deleteRecord,
  setFirmAndPeriod,
  handleError,
} from "../helpers";
import { get } from "lodash";

const baseTable = "Tbl_WB_{FFF}_{DD}_Plans AS [Plan]";

const tables = `
  ${baseTable}
  LEFT OUTER JOIN
    (
      SELECT
        [plan],
        SUM(planAmount) AS planAmount
      FROM
        Tbl_WB_{FFF}_{DD}_PlanOrders
      GROUP BY
        [plan]
    ) AS PlanOrders ON PlanOrders.[plan]=[Plan].id
  LEFT OUTER JOIN
    (
      SELECT
        ORF.DOCODE AS docNr,
        planOrder.[plan]
      FROM
        LG_{FFF}_{DD}_ORFICHE AS ORF,
        LG_{FFF}_{DD}_ORFLINE AS ORL,
        Tbl_WB_{FFF}_{DD}_PlanOrders AS planOrder
      WHERE
        ORF.LOGICALREF=ORL.ORDFICHEREF AND
        ORL.LOGICALREF=planOrder.[order] AND        
        planOrder.id IN (
          SELECT
            MAX(id)
          FROM
            Tbl_WB_{FFF}_{DD}_PlanOrders            
          WHERE
          [plan]=planOrder.[plan] AND
          (
            marked IS NULL OR
            marked=0
          ) AND (
            deleteInWeighing IS NULL OR
            deleteInWeighing=0
          )          
        )
      GROUP BY
        ORF.DOCODE,
        planOrder.[plan]
    ) AS Orders ON Orders.[plan]=[Plan].id      
  LEFT OUTER JOIN
    LG_{FFF}_CLCARD AS Client ON Client.LOGICALREF=[Plan].client
  LEFT OUTER JOIN
    Tbl_WB_VehicleEntrances AS VehicleEntrance ON VehicleEntrance.id=[Plan].vehicleEntrance 
  LEFT OUTER JOIN
    Tbl_WB_Weighbridges AS Weighbridge ON Weighbridge.id=VehicleEntrance.weighbridge     
  LEFT OUTER JOIN
    L_SHPAGENT AS Carrier ON Carrier.LOGICALREF=VehicleEntrance.carrier
  LEFT OUTER JOIN
    Tbl_WB_Drivers AS Driver ON Driver.id=VehicleEntrance.driver
  LEFT OUTER JOIN
    Tbl_WB_Vehicles AS Vehicle ON Vehicle.id=VehicleEntrance.vehicle   
`;

const baseFields = `
    [Plan].id AS id,
    [Plan].planNr AS planNr,    
    [Plan].planType AS planType,
    [Plan].status AS status,       
    [Plan].parent AS parent,    
    [Plan].hasChild AS hasChild,
    [Plan].notes AS notes,
    [Plan].createInWeighing AS createInWeighing,
    PlanOrders.planAmount AS planAmount,
    Orders.docNr AS docNr,     
    Client.LOGICALREF AS [client.id],
    Client.CODE AS [client.code],
    Client.DEFINITION_ AS [client.name],  
    Weighbridge.id AS [vehicleEntrance.weighbridge.id],       
    Weighbridge.name AS [vehicleEntrance.weighbridge.name],     
    Carrier.CODE AS [vehicleEntrance.carrier.code],     
    Carrier.TITLE AS [vehicleEntrance.carrier.name],        
    Vehicle.plateNr AS [vehicleEntrance.vehicle.plateNr],
    Vehicle.capacity AS [vehicleEntrance.vehicle.capacity],     
    Driver.driverNr AS [vehicleEntrance.driver.driverNr],    
    Driver.name AS [vehicleEntrance.driver.name],  
    Driver.tckNr AS [vehicleEntrance.driver.tckNr],   
    VehicleEntrance.id AS [vehicleEntrance.id],
    VehicleEntrance.entranceDate AS [vehicleEntrance.entranceDate],    
    VehicleEntrance.status AS [vehicleEntrance.status],
    (
      CASE [Plan].status
        WHEN 1 THEN [Plan].planDate
        ELSE [Plan].approveDate
      END
    ) AS lastTransactionDate
`;

const updateTable = "Tbl_WB_{FFF}_{DD}_Plans";

const updateFields = `
    id,
    planType,
    planNr,
    status,
    planDate,
    approveDate,
    client,
    vehicleEntrance,
    notes,
    (
      CASE status
        WHEN 1 THEN planDate
        WHEN 2 THEN approveDate
      END
    ) AS lastTransactionDate    
  `;

const sort = {
  over: "[Plan].planDate desc, [Plan].approveDate desc",
  orderBy: "planNr",
  order: "desc",
};

async function createPlanNr(req: Request) {
  const prefix = moment().format("YYMDDHH");

  const plan = (
    await config.sql.query(
      setFirmAndPeriod(
        req,
        `
          SELECT
            TOP 1 CAST(REPLACE(planNr, '${prefix}', '') AS int) + 1 AS NR
          FROM
            Tbl_WB_{FFF}_{DD}_Plans
          WHERE
            planNr LIKE '${prefix}___'  
          ORDER BY
            planNr DESC
        `
      )
    )
  ).recordset[0];

  return `${prefix}${plan ? ("000" + plan.NR).slice(-3) : "001"}`;
}

export function updatePlanAndVehicleEntranceStatus(
  tableName: string = "Plans",
  remove?: boolean
) {
  return async (req: Request, res: Response, next: Next, cb: Function) => {
    const id = req.params.id || 0;

    const vehicleEntrance =
      get(req.body, "vehicleEntrance.id") ||
      get(req.body, "vehicleEntrance") ||
      0;

    if (id) {
      const planCondition =
        tableName === "Plans"
          ? "1=1"
          : setFirmAndPeriod(req, `
              id<>(
                SELECT
                  ISNULL(vehicleEntrance, 0)  
                FROM
                  Tbl_WB_{FFF}_{DD}_Plans
                WHERE
                  id=(
                    SELECT
                      [plan]
                    FROM
                      Tbl_WB_{FFF}_{DD}_Weighings
                    WHERE
                      id=${id}
                  )
              )
            `);

      await config.sql.query(
        setFirmAndPeriod(
          req,
          `
            UPDATE
              Tbl_WB_VehicleEntrances
            SET
              [status]=${VehicleStatus.Pending}
            WHERE
              id=(
                SELECT
                  vehicleEntrance
                FROM
                  Tbl_WB_{FFF}_{DD}_${tableName}
                WHERE
                  id=${id}
              ) AND
              ${planCondition}
        `
        )
      );
    }

    if (tableName === "Weighings") {
      if (id) {
        if (remove) {
          const weighingCondition = `
            (
              SELECT
                [plan]
              FROM
                Tbl_WB_{FFF}_{DD}_Weighings
              WHERE
                id=${id}
            )        
          `;

          const planCondition = `
            [plan] IN (
              SELECT
                id
              FROM
                Tbl_WB_{FFF}_{DD}_Plans
              WHERE
                id=${weighingCondition}
            )            
          `;

          await config.sql.query(
            setFirmAndPeriod(
              req,
              `
                BEGIN
                  UPDATE
                    Tbl_WB_VehicleEntrances
                  SET
                    status=${VehicleStatus.Pending}                    
                  FROM
                    Tbl_WB_VehicleEntrances AS VehicleEntrance,
                    Tbl_WB_{FFF}_{DD}_Plans AS [Plans]
                  WHERE
                    VehicleEntrance.id=[Plans].vehicleEntrance AND
                    [Plans].id=${weighingCondition}

                  UPDATE
                    Tbl_WB_{FFF}_{DD}_Plans
                  SET
                    status=${PlanStatus.Pending},
                    vehicleEntrance=NULL
                  WHERE
                    id=${weighingCondition}                    

                  DELETE FROM
                    Tbl_WB_{FFF}_{DD}_Plans
                  WHERE
                    createInWeighing=1 AND
                    id=${weighingCondition}

                  DELETE FROM
                    Tbl_WB_{FFF}_{DD}_PlanOrders
                  WHERE
                    createInWeighing=1 AND
                    ${planCondition}   
                    
                  UPDATE
                    Tbl_WB_{FFF}_{DD}_PlanOrders
                  SET
                    deleteInWeighing=0
                  WHERE
                    deleteInWeighing=1 AND
                    ${planCondition}  
                END
              `
            )
          );
        } else {
          await config.sql.query(
            setFirmAndPeriod(
              req,
              `
                BEGIN
                  UPDATE
                    Tbl_WB_VehicleEntrances
                  SET
                    status=${VehicleStatus.Pending}
                  FROM
                    Tbl_WB_VehicleEntrances AS VehicleEntrances,
                    Tbl_WB_{FFF}_{DD}_Plans AS Plans,
                    Tbl_WB_{FFF}_{DD}_Weighings AS Weighings              
                  WHERE                
                    Weighings.id=${id} AND                
                    VehicleEntrances.id<>${vehicleEntrance} AND            
                    Plans.id=Weighings.[plan] AND              
                    VehicleEntrances.id=Plans.vehicleEntrance

                  UPDATE
                    Tbl_WB_{FFF}_{DD}_Plans
                  SET
                    [status]=${PlanStatus.Approved},
                    vehicleEntrance=${vehicleEntrance || "NULL"}
                  FROM
                    Tbl_WB_{FFF}_{DD}_Plans AS Plans,
                    Tbl_WB_{FFF}_{DD}_Weighings AS Weighings
                  WHERE
                    Weighings.id=${id} AND
                    Plans.id=Weighings.[plan]
                END
              `
            )
          );

          config.sql.query(
            setFirmAndPeriod(
              req,
              `
                UPDATE
                  Tbl_WB_{FFF}_{DD}_Plans
                SET
                  status=${PlanStatus.Used},
                  approveDate=GETDATE()
                WHERE
                  id=(
                    SELECT
                      [plan]
                    FROM
                      Tbl_WB_{FFF}_{DD}_Weighings
                    WHERE
                      id=${id} AND
                      ${req.body ? req.body.secondWeight || 0 : 0}<>0
                  )
              `
            )
          );
        }
      } else {
        const plan = get(req.body, "[plan]", 0);

        if (plan) {
          await config.sql.query(
            setFirmAndPeriod(
              req,
              `
                BEGIN                
                  UPDATE
                    Tbl_WB_VehicleEntrances
                  SET
                    status=${VehicleStatus.Pending}   
                  FROM
                    Tbl_WB_VehicleEntrances AS VehicleEntrance,
                    Tbl_WB_{FFF}_{DD}_Plans AS [Plan]
                  WHERE
                    VehicleEntrance.id=[Plan].vehicleEntrance AND
                    [Plan].id=${plan}

                  UPDATE
                    Tbl_WB_{FFF}_{DD}_Plans  
                  SET
                    vehicleEntrance=${vehicleEntrance || "NULL"}
                  WHERE
                    id=${plan}
                END
              `
            )
          );
        }
      }
    }

    if (vehicleEntrance && !remove) {
      config.sql.query(
        `
          UPDATE
            Tbl_WB_VehicleEntrances
          SET
            status=${VehicleStatus.Used},
            approveDate=GETDATE(),
            leaveDate=(
              CASE
                WHEN ${req.body?.secondWeight! || 0}=0 THEN NULL
                ELSE
                  CASE
                    WHEN ISNULL(hold, 0)=1 THEN NULL                    
                    WHEN DATEDIFF(n, leaveDate, GETDATE())>60 THEN leaveDate
                    ELSE
                      GETDATE()
                    END
                END
            )
          WHERE
            id=${vehicleEntrance}      
        `
      );
    }
    
    cb(req, res, next);
  };
}

export function beforeUpsert() {
  return async (req: Request, res: Response, next: Next) => {
    if (req.params.id) {
      if (req.body.status == PlanStatus.Approved) {
        req.body.approveDate = new Date();
      }

      return next();
    }

    req.body.status = req.body.createInWeighing
      ? PlanStatus.Approved
      : PlanStatus.Pending;

    req.body.planDate = new Date();
    req.body.planNr = await createPlanNr(req);

    if (req.body.createInWeighing) {
      req.body.approveDate = new Date();
    }

    next();
  };
}

export function query() {
  return getRecords(baseTable, tables, baseFields, sort, (req: Request) => {
    const searchInfo = req.query.searchInfo
      ? JSON.parse(req.query.searchInfo)
      : null;

    var filter = +req.query.planId
      ? `
        (
          (
            ${req.query.planId}=-1
          ) OR (
            [Plan].id=${req.query.planId} OR
            [Plan].parent=${req.query.planId}
          )
        )      
      `
      : searchInfo && searchInfo.includeSplit === "true"
      ? "1=1"
      : `
        (
          [Plan].parent IS NULL OR
          [Plan].parent=0
        )
      `;

    filter = `
          ${filter} AND (
            [Plan].vehicleEntrance IS NULL OR
            [Plan].vehicleEntrance=0 OR
            ${getWeighbridgeFilter(req.user, "VehicleEntrance.weighbridge")}
          )
    `;

    if (req.query.useable === "true") {
      filter = `
        ${filter} AND (
          [Plan].status=${PlanStatus.Approved} AND
          [Plan].id<>ISNULL((
            SELECT
              TOP 1 [plan]
            FROM
              Tbl_WB_{FFF}_{DD}_Weighings
            WHERE
              [plan]=[Plan].id
          ), 0)
        )
      `;
    }

    if (req.query.q) {
      filter = `
          ${filter} AND (
            [Plan].planNr LIKE '%${req.query.q}%' OR
            Client.CODE LIKE '%${req.query.q}%' OR
            Client.DEFINITION_ LIKE '%${req.query.q}%' OR
            Weighbridge.name LIKE '%${req.query.q}%' OR                 
            Carrier.TITLE LIKE '%${req.query.q}%' OR
            Vehicle.plateNr LIKE '%${req.query.q}%' OR
            Driver.name LIKE '%${req.query.q}%' OR
            Driver.tckNr LIKE '%${req.query.q}%' OR
            [Plan].notes LIKE '%${req.query.q}%'
          )
      `;
    }

    if (searchInfo) {
      const searchQuery = buildSearchInfo([
        { fields: "[Plan].planNr", value: searchInfo.planNr },
        { fields: "Client.CODE,Client.DEFINITION_", value: searchInfo.client },
        { fields: "Carrier.TITLE", value: searchInfo.carrier },
        { fields: "Vehicle.plateNr", value: searchInfo.plateNr },
        { fields: "Driver.name,Driver.tckNr", value: searchInfo.driver },
      ]);

      if (searchQuery) {
        filter = `
          (
            ${filter}
          ) AND (      
            ${searchQuery}
          )
        `;
      }

      if (searchInfo.planType) {
        filter = `
          ${filter} AND (
            ${+searchInfo.planType}<=0 OR
            [Plan].planType=${searchInfo.planType}
          )
        `;
      }

      if (searchInfo.planStatus) {
        filter = `
          ${filter} AND (
            ${+searchInfo.planStatus}<=0 OR
            [Plan].status=${searchInfo.planStatus}
          )
        `;
      }

      if (+searchInfo.weighbridge) {
        filter = `
          (
            ${filter}
          ) AND ( 
            Weighbridge.id=${searchInfo.weighbridge}
          )
        `;
      }

      if (searchInfo.item) {
        filter = `
          (
            ${filter}
          ) AND (      
            [Plan].id IN (
              SELECT
                [plan]
              FROM
                Tbl_WB_{FFF}_{DD}_PlanOrders AS PlanOrder
              WHERE
                [plan]=[Plan].id AND
                [order] IN (
                  SELECT
                    OLN.LOGICALREF
                  FROM
                    LG_{FFF}_ITEMS AS ITM,
                    LG_{FFF}_{DD}_ORFLINE AS OLN
                  WHERE
                    OLN.LOGICALREF=PlanOrder.[order] AND
                    ITM.LOGICALREF=OLN.STOCKREF AND (
                      ITM.CODE LIKE '%${searchInfo.item}%' OR
                      ITM.NAME LIKE '%${searchInfo.item}%'
                    )
                )
            )
          )
        `;
      }

      if (searchInfo.orderNr || searchInfo.docNr) {
        filter = `
          (
            ${filter}
          ) AND (      
            [Plan].id IN (
              SELECT
                [plan]
              FROM
                Tbl_WB_{FFF}_{DD}_PlanOrders AS PlanOrder
              WHERE
                [plan]=[Plan].id AND
                [order] IN (
                  SELECT
                    OLN.LOGICALREF
                  FROM
                    LG_{FFF}_{DD}_ORFLINE AS OLN
                  WHERE
                    OLN.ORDFICHEREF IN (
                      SELECT
                        LOGICALREF
                      FROM
                        LG_{FFF}_{DD}_ORFICHE AS ORF
                      WHERE
                        ORF.LOGICALREF=OLN.ORDFICHEREF AND
                        (
                          (
                            '${searchInfo.orderNr}'<>'' AND
                            ORF.FICHENO LIKE '%${searchInfo.orderNr}%'
                          ) ${ searchInfo.orderNr && searchInfo.docNr ? "AND" : "OR" }
                          (
                            '${searchInfo.docNr}'<>'' AND
                            ORF.DOCODE LIKE '%${searchInfo.docNr}%'
                          )
                        )
                    )
                )
            )
          )
        `;
      }

      if (searchInfo.beginDate) {
        filter += searchInfo.endDate
          ? `
                  AND (
                    (
                      CAST([Plan].planDate AS date) BETWEEN '${getSQLDate(
                        searchInfo.beginDate
                      )}' AND '${getSQLDate(searchInfo.endDate)}'
                    ) OR (
                      CAST([Plan].approveDate AS date) BETWEEN '${getSQLDate(
                        searchInfo.beginDate
                      )}' AND '${getSQLDate(searchInfo.endDate)}'
                    )
                  )
                `
          : `
                  AND  (
                    CAST([Plan].planDate AS date)='${getSQLDate(
                      searchInfo.beginDate
                    )}' OR
                    CAST([Plan].approveDate AS date)='${getSQLDate(
                      searchInfo.beginDate
                    )}'
                  )
                `;
      }
    }

    return filter;
  });
}

export function detail() {
  return getRecords(
    baseTable,
    tables,
    baseFields,
    sort,
    (req: Request) => {
      return `[Plan].id='${req.params.id}'`;
    },
    true
  );
}

export function insert() {
  return createRecord(
    updateTable,
    updateFields,
    "planNr",
    updatePlanAndVehicleEntranceStatus()
  );
}

export function update() {
  return updateRecord(
    updateTable,
    updateFields,
    updatePlanAndVehicleEntranceStatus()
  );
}

export function remove() {
  return deleteRecord(updateTable, updatePlanAndVehicleEntranceStatus());
}

export function fixSplit() {
  return async (req: Request, res: Response, next: Next) => {
    const id = req.params.id;

    await config.sql.query(
      setFirmAndPeriod(
        req,
        `
          UPDATE
            Tbl_WB_{FFF}_{DD}_Plans
          SET
            hasChild=0
          WHERE
            id=${id} AND
            id NOT IN (
              SELECT
                parent
              FROM
                Tbl_WB_{FFF}_{DD}_Plans
              WHERE
                parent=${id}
            )
        `
      )
    );

    await config.sql.query(
      setFirmAndPeriod(
        req,
        `
          UPDATE
            Tbl_WB_{FFF}_{DD}_Plans
          SET
            parent=NULL
          WHERE
            parent=${id} AND
            parent NOT IN (
              SELECT
                id
              FROM
                Tbl_WB_{FFF}_{DD}_Plans
              WHERE
                id=${id}
            )
        `
      )
    );

    res.send();
  };
}

export function split() {
  return async (req: Request, res: Response, next: Next) => {
    const splitAmount = req.body.amount;

    var splitted = false;
    var splitCount = 1;

    const split = () => {
      config.sql
        .query(
          setFirmAndPeriod(
            req,
            `
              SELECT
                *
              FROM
                Tbl_WB_{FFF}_{DD}_PlanOrders
              WHERE
                [plan]=${req.params.id} AND
                originalAmount>${splitAmount} AND
                FLOOR(originalAmount/${splitAmount})<>0 AND
                (
                  planAmount-
                  FLOOR(originalAmount/${splitAmount})
                )>=FLOOR(originalAmount/${splitAmount})               
            `
          )
        )
        .then(async (result: any) => {
          if (!result.recordset[0] || splitCount === splitAmount) {
            if (splitted) {
              await config.sql.query(
                setFirmAndPeriod(
                  req,
                  `
                    UPDATE
                      Tbl_WB_{FFF}_{DD}_Plans
                    SET
                      hasChild=1
                    WHERE
                      id=${req.params.id}
                  `
                )
              );

              setLog(
                setFirmAndPeriod(req, updateTable),
                req.params.id,
                req,
                LogOperationType.Split
              );

              config.sql.query(
                setFirmAndPeriod(
                  req,
                  `
                    UPDATE
                      Tbl_WB_{FFF}_{DD}_PlanOrders
                    SET
                      originalAmount=planAmount,
                      realAmount=planAmount
                    WHERE
                      [plan]=${req.params.id} OR
                      [plan] IN (
                        SELECT
                          id
                        FROM
                          Tbl_WB_{FFF}_{DD}_Plans
                        WHERE
                          parent=${req.params.id}  
                      )
                  `
                )
              );
            }

            splitted
              ? res.send()
              : next(
                  new restifyErrors.InternalServerError(
                    i18n.__("planSplitError")
                  )
                );

            return;
          }

          const planNr = await createPlanNr(req);

          await config.sql.query(
            setFirmAndPeriod(
              req,
              `
                INSERT INTO
                  Tbl_WB_{FFF}_{DD}_Plans
                  (
                    planNr,                  
                    parent,
                    planDate,                                          
                    planType,
                    client,                 
                    status,
                    notes
                  )
                  SELECT
                    '${planNr}',                    
                    '${req.params.id}',
                    GETDATE(),
                    planType,                      
                    client,
                    1,
                    notes
                  FROM
                    Tbl_WB_{FFF}_{DD}_Plans
                  WHERE
                    id=${req.params.id}
              `
            )
          );

          config.sql
            .query(
              setFirmAndPeriod(
                req,
                `
                  SELECT
                    id
                  FROM
                    Tbl_WB_{FFF}_{DD}_Plans
                  WHERE
                    planNr='${planNr}'
                `
              )
            )
            .then((result) =>
              setLog(
                setFirmAndPeriod(req, updateTable),
                result.recordset[0].id,
                req,
                LogOperationType.Create
              )
            );

          await config.sql.query(
            setFirmAndPeriod(
              req,
              `
                INSERT INTO
                  Tbl_WB_{FFF}_{DD}_PlanOrders
                  (
                    [plan],
                    [order],
                    planAmount,
                    marked,
                    createInWeighing,
                    deleteInWeighing

                  )  
                  SELECT
                    [Plan].id,
                    PlanOrder.[order],
                    FLOOR(PlanOrder.originalAmount/${splitAmount}),            
                    0,
                    0,
                    0
                  FROM
                    Tbl_WB_{FFF}_{DD}_Plans AS [Plan],                  
                    Tbl_WB_{FFF}_{DD}_PlanOrders AS PlanOrder
                  WHERE
                    [Plan].planNr='${planNr}' AND
                    PlanOrder.[plan]=[Plan].parent AND
                    PlanOrder.originalAmount>${splitAmount} AND
                    FLOOR(PlanOrder.originalAmount/${splitAmount})<>0
              `
            )
          );

          await config.sql.query(
            setFirmAndPeriod(
              req,
              `
                UPDATE
                  Tbl_WB_{FFF}_{DD}_PlanOrders
                SET
                  planAmount=planAmount-FLOOR(originalAmount/${splitAmount})
                WHERE
                  [plan]=${req.params.id} AND
                  planAmount>FLOOR(originalAmount/${splitAmount})
              `
            )
          );

          splitted = true;
          splitCount++;

          split();
        })
        .catch(handleError(res));
    };

    await config.sql.query(
      setFirmAndPeriod(
        req,
        `
          UPDATE
            Tbl_WB_{FFF}_{DD}_PlanOrders
          SET
            originalAmount=planAmount
          WHERE
            [plan]=${req.params.id}
        `
      )
    );

    split();
  };
}

import moment from "moment";
import restifyErrors from "restify-errors";
import { Request, Response, Next } from "restify";

import config from "../config";
import { setFirmAndPeriod } from "../helpers";

const got = require("got");

export function init(undo: boolean = false) {
  return (req: Request, res: Response, next: Next) => {
    config.sql.query(
      setFirmAndPeriod(
        `
            UPDATE
                Tbl_WB_{FFF}_{DD}_Weighings
            SET
                syncRef=${undo ? 0 : -1}
            WHERE
                id=${req.params.id}
        `
      )
    );
    
    undo ? res.send() : next();
  };
}

export function insert() {
  return async (req: Request, res: Response, next: Next) => {
    const order: any = (
      await config.sql.query(
        setFirmAndPeriod(
          `
                SELECT                    
                    ORF.*,
                    CL.CODE AS CLCODE
                FROM
                    LG_{FFF}_CLCARD AS CL,
                    LG_{FFF}_{DD}_ORFICHE AS ORF
                WHERE
                    CL.LOGICALREF=ORF.CLIENTREF AND
                    ORF.LOGICALREF=(                        
                        SELECT
                            TOP 1 OLN.ORDFICHEREF
                        FROM
                            Tbl_WB_{FFF}_{DD}_PlanOrders AS PlanOrders,
                            Tbl_WB_{FFF}_{DD}_Weighings AS Weighings,
                            LG_{FFF}_{DD}_ORFLINE AS OLN
                        WHERE
                            OLN.LOGICALREF=PlanOrders.[order] AND

                            PlanOrders.[plan]=Weighings.[plan] AND
                            Weighings.id=${req.params.id}
                    )
            `
        )
      )
    ).recordset[0];

    const vehicleEntrance: any = (
      await config.sql.query(
        setFirmAndPeriod(
          `
                  SELECT
                    Drivers.name AS driverName,
                    Drivers.tckNr AS driverTckNr,
                    Vehicles.plateNr AS plateNr,                    
                    Vehicles.trailerNr AS trailerNr,                                        
                    Weighbridges.name AS fichePrefix                   
                  FROM
                      Tbl_WB_Drivers AS Drivers,                  
                      Tbl_WB_Vehicles AS Vehicles,                        
                      Tbl_WB_Weighbridges AS Weighbridges,
                      Tbl_WB_VehicleEntrances AS VehicleEntrances,
                      Tbl_WB_{FFF}_{DD}_Weighings AS Weighings
                  WHERE
                      Drivers.id=VehicleEntrances.driver AND
                      Vehicles.id=VehicleEntrances.vehicle AND
                      Weighbridges.id=VehicleEntrances.weighbridge AND
                      VehicleEntrances.id=Weighings.vehicleEntrance AND
                      Weighings.id=${req.params.id}
              `
        )
      )
    ).recordset[0];

    const getFicheNr = async (trCode: string, prefix: string) => {
      const fiche = (
        await config.sql.query(
          setFirmAndPeriod(
            `
                        SELECT
                            TOP 1 CAST(REPLACE(FICHENO, '${prefix}', '') AS int) + 1 AS NR
                        FROM
                            LG_{FFF}_{DD}_STFICHE
                        WHERE
                            TRCODE=${trCode} AND
                            FICHENO LIKE '${prefix}_________'
                        ORDER BY
                            FICHENO DESC
                    `
          )
        )
      ).recordset[0];

      return `${prefix}${
        fiche ? ("000000000" + fiche.NR).slice(-9) : "000000001"
      }`;
    };

    if (order) {
      const date = new Date();

      var body: any = {
        DataObjectParameter: {
          FillAccCodesOnPreSave: true,
        },
      };

      body.DATE = moment(date).format("DD.MM.YYYY");

      body.TIME =
        date.getMilliseconds() +
        256 * date.getSeconds() +
        65536 * date.getMinutes() +
        16777216 * date.getHours();

      body.DOC_DATE = body.DATE;
      body.DOC_TIME = body.TIME;

      body.SHIP_DATE = body.DATE;
      body.SHIP_TIME = body.TIME;

      body.TYPE = order.TRCODE === 2 ? 1 : 8;

      body.NUMBER = await getFicheNr(body.TYPE, vehicleEntrance.fichePrefix);

      body.ARP_CODE = order.CLCODE;

      body.AUXIL_CODE = order.SPECODE;

      body.SOURCE_WH = order.SOURCEINDEX;
      body.SOURCE_COST_GRP = order.SOURCECOSTGRP;

      body.VATEXCEPT_CODE = order.VATEXCEPTCODE;
      body.VATEXCEPT_REASON = order.VATEXCEPTREASON;

      body.CURRSEL_TOTALS = order.GENEXCTYP;
      body.CURRSEL_DETAILS = order.LINEEXCTYP;
      body.CURR_TRANSACTION = order.TRCURR;

      body.DEDUCTIONPART1 = 2;
      body.DEDUCTIONPART2 = 3;

      body.DISP_STATUS = 1;

      body.EDESPATCH = 1;
      body.EINVOICE = 1;
      body.EINVOICE_PROFILEID = 1;

      body.EINVOICE_DRIVERNAME1 = vehicleEntrance.driverName
        .split(" ")
        .slice(0, -1)
        .join(" ");
      body.EINVOICE_DRIVERSURNAME1 = vehicleEntrance.driverName
        .split(" ")
        .slice(-1)
        .join(" ");

      body.EINVOICE_DRIVERTCKNO1 = vehicleEntrance.driverTckNr;
      body.EINVOICE_PLATENUM1 = vehicleEntrance.plateNr;
      body.EINVOICE_CHASSISNUM1 = vehicleEntrance.trailerNr;
    }

    try {
      const data = await got.post(
        `${config.erpServiceUrl}/api/v1/salesDispatches`,
        {
          responseType: "json",
          headers: {
            Authorization: "Bearer " + config.erpAccessToken,
          },
          json: body,
        }
      );

      await config.sql.query(
        setFirmAndPeriod(
          `
                    UPDATE
                        Tbl_WB_{FFF}_{DD}_Weighings
                    SET
                        syncRef=${data.body ? data.body.INTERNAL_REFERENCE : 0}
                    WHERE
                        id=${req.params.id}
                `
        )
      );

      res.json(data.body);
    } catch (e) {
      next(new restifyErrors.InternalServerError(e));
    }
  };
}

export function remove() {
  return async (req: Request, res: Response, next: Next) => {
    const weighing = (
      await config.sql.query(
        setFirmAndPeriod(
          `
                    SELECT
                        syncRef
                    FROM
                        Tbl_WB_{FFF}_{DD}_Weighings
                    WHERE
                        id=${req.params.id}
                `
        )
      )
    ).recordset[0];

    const dispatch = (
      await config.sql.query(
        setFirmAndPeriod(
          `
                      SELECT
                          1
                      FROM
                          LG_{FFF}_{DD}_STFICHE
                      WHERE
                          LOGICALREF=${weighing.syncRef}
                  `
        )
      )
    ).recordset;

    try {
      if (dispatch[0]) {
        await got.delete(
          `${config.erpServiceUrl}/api/v1/salesDispatches/${weighing.syncRef}`,
          {
            headers: {
              Authorization: "Bearer " + config.erpAccessToken,
            },
          }
        );
      }

      next();
    } catch (e) {
      next(new restifyErrors.InternalServerError(e));
    }
  };
}

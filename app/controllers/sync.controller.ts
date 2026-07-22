import moment from "moment";
import async from "async";
import i18n from "i18n";
import restifyErrors from "restify-errors";
import { Request, Response, Next } from "restify";

import config from "../config";
import { LogOperationType } from "../constants";
import { setLog, setFirmAndPeriod, fetchPlanOrderLotsByPlan, mapPlanOrderLotRow, buildLogoSlDetails, resolveDispatchLineFromLots, consolidatePlanOrdersByOrder } from "../helpers";
import { get } from "lodash";

const got = require("got");

function setSyncRef(req: Request, id: number, undo: boolean = false) {
  config.sql.query(
    setFirmAndPeriod(
      req,
      `
          UPDATE
              Tbl_WB_{FFF}_{DD}_Weighings
          SET
              syncRef=${undo ? 0 : -1},
              dispatchNr=${undo ? "''" : "dispatchNr"}                
          WHERE
              id=${id}
      `
    )
  );
}

export function init(undo: boolean = false) {
  return (req: Request, res: Response, next: Next) => {
    setSyncRef(req, req.params.id, undo);

    setLog(
      setFirmAndPeriod(req, "Tbl_WB_{FFF}_{DD}_Weighings"),
      req.params.id,
      req,
      LogOperationType.Update,
      undo ? "İrsaliye geri alındı." : "İrsaliye kaydedildi."
    );

    undo ? res.send() : next();
  };
}

export function insert() {
  return async (req: Request, res: Response, next: Next) => {
    const order: any = (
      await config.sql.query(
        setFirmAndPeriod(
          req,
          `
                SELECT                    
                    ORF.*,
                    CL.CODE AS CLCODE,
                    CL.PROFILEID AS PROFILEID, 
                    ISNULL(RV.CODE, '') AS SHIPACCCODE,                
                    ISNULL(SH.CODE, '') AS SHIPCODE,   
                    ISNULL(SH.NAME, '') AS SHIPDEF,                       
                    ISNULL(SLS.CODE, '') AS SALESMANCODE,   
                    ISNULL(EXC.RATES1, ORF.TRRATE) AS PRICERATE                    
                FROM
                    LG_{FFF}_CLCARD AS CL,
                    LG_{FFF}_{DD}_ORFICHE AS ORF

                    LEFT OUTER JOIN
                      LG_{FFF}_CLCARD AS RV ON RV.LOGICALREF=ORF.RECVREF

                    LEFT OUTER JOIN
                      LG_{FFF}_SHIPINFO AS SH ON SH.LOGICALREF=ORF.SHIPINFOREF                    

                    LEFT OUTER JOIN
                      LG_SLSMAN AS SLS ON SLS.LOGICALREF=ORF.SALESMANREF 

                    LEFT OUTER JOIN
                      L_DAILYEXCHANGES AS EXC ON
                        EXC.CRTYPE=ORF.TRCURR AND
                        EXC.EDATE=CONVERT(date, GETDATE())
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

    if (!order) {
      next(new restifyErrors.NotFoundError());
    }

    const weighingInfo: any = (
      await config.sql.query(
        setFirmAndPeriod(
          req,
          `
                  SELECT
                    Drivers.name AS driverName,
                    Drivers.tckNr AS driverTckNr,
                    Drivers.phoneNr AS phoneNr,
                    Vehicles.plateNr AS plateNr,                    
                    Vehicles.trailerNr AS trailerNr,                                        
                    Weighbridges.dispatchPrefix AS dispatchPrefix,
                    Plans.planNr AS planNr,
                    Weighings.firstWeight AS firstWeight,
                    Weighings.secondWeight AS secondWeight,
                    ABS(Weighings.secondWeight-Weighings.firstWeight) AS netWeight,
                    ISNULL(SHA.CODE, '') AS carrier,
                    ISNULL(Weighings.notes, '') AS notes                 
                  FROM
                      Tbl_WB_{FFF}_{DD}_Weighings AS Weighings,
                      Tbl_WB_{FFF}_{DD}_Plans AS Plans,
                      Tbl_WB_Drivers AS Drivers,                  
                      Tbl_WB_Vehicles AS Vehicles,                        
                      Tbl_WB_Weighbridges AS Weighbridges,
                      Tbl_WB_VehicleEntrances AS VehicleEntrances
                  LEFT OUTER JOIN
                      L_SHPAGENT AS SHA ON SHA.LOGICALREF=VehicleEntrances.carrier
                  WHERE
                      Drivers.id=VehicleEntrances.driver AND
                      Vehicles.id=VehicleEntrances.vehicle AND
                      Weighbridges.id=VehicleEntrances.weighbridge AND
                      VehicleEntrances.id=Weighings.vehicleEntrance AND
                      Weighings.id=${req.params.id} AND
                      Plans.id=Weighings.[plan]
              `
        )
      )
    ).recordset[0];

    const getFicheNr = async (prefix: string) => {
      const fiche = (
        await config.sql.query(
          setFirmAndPeriod(
            req,
            `
                SELECT
                    TOP 1 CAST(REPLACE(FICHENO, '${prefix}', '') AS int) + 1 AS NR
                FROM
                    LG_{FFF}_{DD}_STFICHE
                WHERE
                    TRCODE In (1, 8, 25) AND FICHENO LIKE '${prefix}[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]'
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

    const planOrders = (
      await config.sql.query(
        setFirmAndPeriod(
          req,
          `
            SELECT
              PlanOrders.*,  
              ISNULL(FCT.PROCUREINVEN, OLN.SOURCEINDEX) AS sourceIndex
            FROM
              Tbl_WB_{FFF}_{DD}_PlanOrders AS PlanOrders,
              Tbl_WB_{FFF}_{DD}_Plans AS Plans,
              Tbl_WB_{FFF}_{DD}_Weighings AS Weighings,

              LG_{FFF}_{DD}_ORFLINE AS OLN
                 
              LEFT OUTER JOIN
                LG_{FFF}_ITMFACTP AS FCT
                  ON FCT.ITEMREF=OLN.STOCKREF               
            WHERE
              OLN.LOGICALREF=PlanOrders.[order] AND
              (
                PlanOrders.marked IS NULL OR
                PlanOrders.marked=0
              ) AND            
              (
                PlanOrders.deleteInWeighing IS NULL OR
                PlanOrders.deleteInWeighing=0
              ) AND
              PlanOrders.[plan]=Plans.id AND
              Plans.id=Weighings.[plan] AND
              Weighings.id=${req.params.id}
          `
        )
      )
    ).recordset;

    const consolidatedPlanOrders = consolidatePlanOrdersByOrder(planOrders);

    const planId = consolidatedPlanOrders.length
      ? consolidatedPlanOrders[0].plan
      : 0;
    const planOrderLots = planId
      ? await fetchPlanOrderLotsByPlan(req, planId)
      : [];

    const date = new Date();

    const isPurchase = order.TRCODE === 2;
    const isTransfer = order.CYPHCODE === "AT";

    var body: any = {
      DataObjectParameter: {
        FillAccCodesOnPreSave: true,
      },
    };

    body.DATE = moment(date).format("MM.DD.YYYY");

    body.TIME =
      //date.getMilliseconds() +
      256 * date.getSeconds() +
      65536 * date.getMinutes() +
      16777216 * date.getHours();

    body.DOC_NUMBER = req.body.doCode || order.DOCODE || "";

    body.DOC_DATE = req.body.docDate ? new Date(req.body.docDate) : body.DATE;
    body.SHIP_DATE = body.DOC_DATE;

    if (req.body.docDate) {
      body.DOC_TIME =
        //body.DOC_DATE.getMilliseconds() +
        256 * body.DOC_DATE.getSeconds() +
        65536 * body.DOC_DATE.getMinutes() +
        16777216 * body.DOC_DATE.getHours();

      body.SHIP_TIME = body.DOC_TIME;
    } else {
      body.DOC_TIME = body.TIME;
      body.SHIP_TIME = body.TIME;
    }

    body.TYPE = isTransfer ? 25 : isPurchase ? 1 : 8;

    if (isTransfer) {
      body.GROUP = 3;
    }

    body.NUMBER = await getFicheNr(
      isPurchase ? "" : weighingInfo.dispatchPrefix
    );

    body.ARP_CODE = order.CLCODE;

    body.AUXIL_CODE = order.SPECODE;

    body.ARP_CODE_SHPM = order.SHIPACCCODE;
    body.SHIPLOC_CODE = order.SHIPCODE;
    body.SHIPLOC_DEF = order.SHIPDEF;

    body.SALESMANCODE = order.SALESMANCODE;

    body.SOURCE_WH = order.SOURCEINDEX;
    body.SOURCE_COST_GRP = order.SOURCECOSTGRP;

    body.FACTORY = order.FACTORYNR;
    body.DIVISION = order.BRANCH;
    body.DEPARTMENT = order.DEPARTMENT;

    body.PAYDEFREF = order.PAYDEFREF;

    body.VATEXCEPT_CODE = order.VATEXCEPTCODE;
    body.VATEXCEPT_REASON = order.VATEXCEPTREASON;

    body.CURRSEL_TOTALS = order.GENEXCTYP;
    body.CURRSEL_DETAILS = order.LINEEXCTYP;

    body.CURR_TRANSACTION = order.TRCURR;
    body.TC_RATE = order.PRICERATE;

    body.DEDUCTIONPART1 = order.DEDUCTIONPART1;
    body.DEDUCTIONPART2 = order.DEDUCTIONPART2;

    body.DISP_STATUS = 1;

    if (!isPurchase) {
      body.EDESPATCH = 1;
      body.EDESPATCH_PROFILEID = 1;

      if (order.EINVOICE === 1) {
        body.EINVOICE = 1;
        body.EINVOICE_PROFILEID = order.PROFILEID;

        body.EINSTEAD_OF_DISPATCH = 1;

        body.EINVOICE_DRIVERNAME1 = weighingInfo.driverName
          .split(" ")
          .slice(0, -1)
          .join(" ");

        body.EINVOICE_DRIVERSURNAME1 = weighingInfo.driverName
          .split(" ")
          .slice(-1)
          .join(" ");

        body.EINVOICE_DRIVERTCKNO1 = weighingInfo.driverTckNr;
        body.EINVOICE_PLATENUM1 = weighingInfo.plateNr;
        body.EINVOICE_CHASSISNUM1 = weighingInfo.trailerNr;
      } else {
        body.EINVOICE = 2;
        body.EARCHIVEDETR_SENDMOD = 2;

        body.EARCHIVEDETR_INSTEADOFDESP = 1;

        body.EARCHIVEDETR_DRIVERNAME1 = weighingInfo.driverName
          .split(" ")
          .slice(0, -1)
          .join(" ");

        body.EARCHIVEDETR_DRIVERSURNAME1 = weighingInfo.driverName
          .split(" ")
          .slice(-1)
          .join(" ");

        body.EARCHIVEDETR_DRIVERTCKNO1 = weighingInfo.driverTckNr;
        body.EARCHIVEDETR_PLATENUM1 = weighingInfo.plateNr;
        body.EARCHIVEDETR_CHASSISNUM1 = weighingInfo.trailerNr;
      }
    }

    body.UPDCURR = 1;
    body.UPDTRCURR = 1;

    body.SHIPPING_AGENT = weighingInfo.carrier;

    var n = 4;
    const notes: string[] = weighingInfo.notes.split("\n");

    body.NOTES1 = `${weighingInfo.firstWeight} - ${weighingInfo.secondWeight} - ${weighingInfo.netWeight}`;
    body.NOTES2 = weighingInfo.phoneNr;
    body.NOTES3 = `KANTAR - ${weighingInfo.planNr}`;

    if (isTransfer) {
      body.FOOTNOTE1 = body.NOTES1;
      body.FOOTNOTE2 = body.NOTES2;
      body.FOOTNOTE3 = body.NOTES3;
    }

    notes.forEach((note: string) => {
      if (n === 7) {
        return;
      }

      body[`${isTransfer ? "FOOTNOTE" : "NOTES"}${n++}`] = note.slice(0, 49);
    });

    var items: any = [];

    async.eachSeries(
      consolidatedPlanOrders,
      (planOrder: any, cb: Function) => {
        if (isTransfer && items.length === 0) {
          body.DEST_WH = planOrder.warehouse;
          body.DEST_COST_GRP = planOrder.warehouse;
        }

        config.sql
          .query(
            setFirmAndPeriod(
              req,
              `
                SELECT
                  OLN.*,
                  ORF.TRRATE AS PRICERATE,
                  ITM.CODE AS ITEMCODE,
                  USL.CODE AS UNITCODE,
                  VRNT.CODE AS VARIANTCODE,
                  VRNT.NAME AS VARIANTNAME
                FROM
                  LG_{FFF}_{DD}_ORFLINE AS OLN
                  INNER JOIN
                    LG_{FFF}_{DD}_ORFICHE AS ORF
                      ON ORF.LOGICALREF=OLN.ORDFICHEREF
                  INNER JOIN
                    LG_{FFF}_ITEMS AS ITM
                      ON ITM.LOGICALREF=OLN.STOCKREF
                  INNER JOIN
                    LG_{FFF}_UNITSETL AS USL
                      ON USL.LOGICALREF=OLN.UOMREF
                  LEFT OUTER JOIN
                    LG_{FFF}_VARIANT AS VRNT
                      ON VRNT.LOGICALREF=OLN.VARIANTREF AND ISNULL(OLN.VARIANTREF, 0)>0
                WHERE
                  OLN.LOGICALREF=${planOrder.order}
              `
            )
          )
          .then(async (orderLine: any) => {
            const line = orderLine.recordset[0];
            const edtPrice = line.PRICERATE
              ? line.PRICE / line.PRICERATE
              : line.PRICE;

            if (isPurchase) {
              line.SOURCEINDEX = planOrder.warehouse;
              line.SOURCECOSTGRP = planOrder.warehouse;
            } else {
              line.SOURCEINDEX =
                planOrder.sourceIndex ||
                planOrder.warehouse ||
                order.SOURCEINDEX ||
                line.SOURCEINDEX;
              line.SOURCECOSTGRP = line.SOURCEINDEX;

              if (isTransfer) {
                line.DESTINDEX = planOrder.warehouse;
                line.DESTCOSTGRP = planOrder.warehouse;
              } else {
                config.sql.query(
                  setFirmAndPeriod(
                    req,
                    `
                        UPDATE
                          LG_{FFF}_{DD}_ORFLINE
                        SET
                          SOURCEINDEX=${line.SOURCEINDEX},
                          SOURCECOSTGRP=${line.SOURCEINDEX}
                        WHERE
                          LOGICALREF=${planOrder.order}
                      `
                  )
                );
              }
            }

            const orderLots = planOrderLots
              .filter((lot: any) => +lot.orderId === +planOrder.order)
              .map(mapPlanOrderLotRow);

            const sourceWh =
              planOrder.warehouse ||
              line.SOURCEINDEX ||
              order.SOURCEINDEX ||
              body.SOURCE_WH;

            const planAmount = planOrder.realAmount || planOrder.planAmount;

            const buildItem = (
              quantity: number,
              unitCode: string,
              uInfo1: number,
              uInfo2: number,
              slDetails?: any
            ) => {
              const item: any = {
                TYPE: 0,
                MASTER_CODE: line.ITEMCODE,
                ITEM_CODE: line.ITEMCODE,
                ORDER_REFERENCE: line.LOGICALREF,
                SOURCEINDEX: line.SOURCEINDEX,
                SOURCECOSTGRP: line.SOURCECOSTGRP,
                DESTINDEX: line.DESTINDEX,
                DESTCOSTGRP: line.DESTCOSTGRP,
                QUANTITY: quantity,
                PRICE: order.PRICERATE ? edtPrice * order.PRICERATE : line.PRICE,
                CURR_TRANSACTION: order.TRCURR,
                TC_XRATE: order.PRICERATE,
                EDT_CURR: order.TRCURR,
                EDT_PRICE: edtPrice,
                EXCHLINE_PRICE: edtPrice,
                UNIT_CODE: unitCode,
                UNIT_CONV1: uInfo1,
                UNIT_CONV2: uInfo2,
                VAT_RATE: line.VAT,
                VATEXCEPT_CODE: line.VATEXCEPTCODE,
                VATEXCEPT_REASON: line.VATEXCEPTREASON,
                DEDUCTION_PART1: line.DEDUCTIONPART1,
                DEDUCTION_PART2: line.DEDUCTIONPART2,
                DEDUCT_CODE: line.DEDUCTCODE,
                DESCRIPTION: line.LINEEXP,
              };

              if (slDetails) {
                item.SL_DETAILS = slDetails;
              }

              if (+line.VARIANTREF > 0) {
                item.VARIANTREF = line.VARIANTREF;
                item.VARIANTCODE = line.VARIANTCODE;
                item.VARIANTNAME = line.VARIANTNAME;
              }

              return item;
            };

            if (+planOrder.tracked && orderLots.length) {
              const dispatchLine = resolveDispatchLineFromLots(orderLots, {
                unitCode: line.UNITCODE,
                uInfo1: line.UINFO1,
                uInfo2: line.UINFO2,
              });

              items.push(
                buildItem(
                  dispatchLine.quantity,
                  dispatchLine.unitCode,
                  dispatchLine.uInfo1,
                  dispatchLine.uInfo2,
                  buildLogoSlDetails(orderLots, sourceWh)
                )
              );
            } else {
              items.push(
                buildItem(
                  planAmount / (line.UINFO2 / line.UINFO1),
                  line.UNITCODE,
                  line.UINFO1,
                  line.UINFO2
                )
              );
            }

            cb();
          });
      },
      async () => {
        const dispatchObject =
          body.TYPE === 25
            ? "itemSlips"
            : body.TYPE === 1
            ? "purchaseDispatches"
            : "salesDispatches";

        body.TRANSACTIONS = { items };

        try {
          const data = await got.post(
            `${config.erpServiceUrl}/api/v1/${dispatchObject}`,
            {
              responseType: "json",
              headers: {
                Authorization: `Bearer ${get(req, "erpAccessToken")}`,
              },
              json: body,
            }
          );

          await config.sql.query(
            setFirmAndPeriod(
              req,
              `
                      UPDATE
                          Tbl_WB_{FFF}_{DD}_Weighings
                      SET
                          dispatchNr='${
                            isPurchase ? req.body.doCode : data.body.NUMBER
                          }',
                          syncRef=${
                            data.body ? data.body.INTERNAL_REFERENCE : 0
                          }
                      WHERE
                          id=${req.params.id}
                  `
            )
          );

          res.json(data.body);
        } catch (error: any) {
          setSyncRef(req, req.params.id, true);

          res.status(400);
          res.send(error.response.body);
        }
      }
    );
  };
}

export function remove() {
  return async (req: Request, res: Response, next: Next) => {
    const weighing = (
      await config.sql.query(
        setFirmAndPeriod(
          req,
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

    if (weighing.syncRef <= 0) {
      return next();
    }

    const dispatch = (
      await config.sql.query(
        setFirmAndPeriod(
          req,
          `
                      SELECT
                          TRCODE,
                          EDESPSTATUS
                      FROM
                          LG_{FFF}_{DD}_STFICHE
                      WHERE
                          LOGICALREF=${weighing.syncRef}
                  `
        )
      )
    ).recordset[0];

    try {
      if (dispatch) {
        if (dispatch.EDESPSTATUS !== 0) {
          next(
            new restifyErrors.BadRequestError(i18n.__("dispatchRemoveError"))
          );
          return;
        }

        await got.delete(
          `${config.erpServiceUrl}/api/v1/${
            dispatch.TRCODE === 25
              ? "itemSlips"
              : dispatch.TRCODE === 1
              ? "purchaseDispatches"
              : "salesDispatches"
          }/${weighing.syncRef}`,
          {
            headers: {
              Authorization: `Bearer ${get(req, "erpAccessToken")}`,
            },
          }
        );
      }

      next();
    } catch (error: any) {
      res.status(400);
      res.send(JSON.parse(error.response.body));
    }
  };
}

import i18n from "i18n";
import moment from "moment";
import got from "got";

import { get, set, map, transform, forEach } from "lodash";

import { Request, Response, Next } from "restify";

import restifyErrors from "restify-errors";

import config from "./config";
import User from "./models/user.model";
import { LogOperationType } from "./constants";

export function getSQLDate(date: Date, short: boolean = true) {
  var formatStr = short ? "YYYY-MM-DD 00:00:00.000" : "YYYY-MM-DD HH:mm:ss.SSS";

  return moment(date).format(formatStr);
}

export function deepen(obj: any) {
  const result = {};

  for (const objectPath in obj) {
    const parts = objectPath.split(".");

    let target = result;

    while (parts.length > 1) {
      const part = parts.shift();

      target = target[part] = target[part] || {};
    }

    target[parts[0]] = obj[objectPath];
  }

  return result;
}

export function setFirmAndPeriod(req: Request, query: string) {
  if (!query) {
    return "";
  }

  query = query.replace(/{FFF}/g, ("000" + +get(req, "firm")).slice(-3));
  query = query.replace(/{DD}/g, ("00" + +get(req, "period")).slice(-2));

  return query;
}

export function validationError(res: Response, statusCode?: number) {
  statusCode = statusCode || 422;

  return function (err: any) {
    return res.send(statusCode, err);
  };
}

export function respondWithResult(res: Response, statusCode?: number) {
  statusCode = statusCode || 200;

  return function (entity?: any) {
    if (entity) {
      return res.send(statusCode, entity);
    }

    return null;
  };
}

export function handleEntityNotFound(next: Next) {
  return function (entity: any) {
    if (!entity) {
      next(
        new restifyErrors.NotFoundError(
          i18n.__("entityNotFound", i18n.__("record"))
        )
      );
      return null;
    }

    return entity;
  };
}

export function handleError(res: Response, statusCode?: any) {
  statusCode = statusCode || restifyErrors.InternalServerError;

  return function (err: any) {
    console.log(err);
    res.send(statusCode, err);
  };
}

export function filterUser(req: Request, res: Response) {
  let user = get(req, "user");
  let owner = user.isSalesman && req.query?.owner ? req.query.owner : user._id;

  return user?.role === "admin" ? {} : { $or: [{ owner }, { user: owner }] };
}

export function setUser() {
  return async (req: Request, res: Response, next: Next) => {
    set(req.body, "user", get(req, "user"));
    next();
  };
}

export async function setLog(
  tableName: string,
  record: number,
  req: Request,
  operation: number,
  notes: string = ""
) {
  if (["Tbl_WB_Drivers", "Tbl_WB_Vehicles"].indexOf(tableName) !== -1) {
    return;
  }

  const user = get(req, "user.id");
  const weighingsTableName = setFirmAndPeriod(
    req,
    "Tbl_WB_{FFF}_{DD}_Weighings"
  );

  if (tableName === weighingsTableName && !notes) {
    const weighing = (
      await config.sql.query(
        `
        SELECT
          secondWeight
        FROM
          ${weighingsTableName}
        WHERE
          id=${record}
      `
      )
    ).recordset[0];

    notes = weighing.secondWeight ? "2. Tartım" : "1. Tartım";
    notes = `${notes} (${get(req, "manual") ? "Elle" : "Otomatik"})`;
  }

  config.sql.query(
    `
        INSERT INTO
          Tbl_WB_Logs
          (
            tableName,
            record,
            [user],
            operation,
            notes,
            date
          )
          VALUES (
            '${tableName}',
            ${record},
            ${user},
            ${operation},
            '${notes}',
            GETDATE()
          )
      `
  );
}

export async function archiveWeighingHistory(
  req: Request,
  weighingId: number
) {
  if (!weighingId || (!req.body.secondWeight && !req.body.firstWeight)) {
    return;
  }

  const weighingTable = setFirmAndPeriod(req, "Tbl_WB_{FFF}_{DD}_Weighings");
  const historyTable = setFirmAndPeriod(req, "Tbl_WB_{FFF}_{DD}_WeighingHistories");

  const existing = (
    await config.sql.query(`
      SELECT
        firstWeight,
        secondWeight,
        ISNULL(notes, '') AS notes
      FROM
        ${weighingTable}
      WHERE
        id=${weighingId}
    `)
  ).recordset[0];

  if (!existing) {
    return;
  }

  let firstWeight: number;
  let secondWeight: number;
  let weightDate: string;

  if (req.body.secondWeight) {
    firstWeight = req.body.firstWeight ?? existing.firstWeight;
    secondWeight = req.body.secondWeight;
    weightDate =
      req.body.secondWeightDate || getSQLDate(new Date(), false);
  } else {
    firstWeight = req.body.firstWeight;
    secondWeight = req.body.secondWeight ?? existing.secondWeight ?? 0;
    weightDate =
      req.body.firstWeightDate || getSQLDate(new Date(), false);
  }

  const lastHistory = (
    await config.sql.query(`
      SELECT
        TOP 1
        firstWeight,
        secondWeight
      FROM
        ${historyTable}
      WHERE
        weighing=${weighingId}
      ORDER BY
        id DESC
    `)
  ).recordset[0];

  if (
    lastHistory &&
    +lastHistory.firstWeight === +firstWeight &&
    +lastHistory.secondWeight === +secondWeight
  ) {
    return;
  }

  const user = get(req, "user.id") || 0;
  const isManual = get(req, "manual") ? 1 : 0;
  const notes = (req.body.notes ?? existing.notes ?? "")
    .toString()
    .replace(/'/g, "''");

  await config.sql.query(`
    INSERT INTO
      ${historyTable}
      (
        weighing,
        firstWeight,
        secondWeight,
        secondWeightDate,
        notes,
        [user],
        isManual
      )
      VALUES (
        ${weighingId},
        ${firstWeight},
        ${secondWeight},
        '${weightDate}',
        '${notes}',
        ${user},
        ${isManual}
      )
  `);
}

export async function deleteWeighingHistories(
  req: Request,
  weighingId: number
) {
  if (!weighingId) {
    return;
  }

  const historyTable = setFirmAndPeriod(
    req,
    "Tbl_WB_{FFF}_{DD}_WeighingHistories"
  );

  await config.sql.query(`
    DELETE FROM
      ${historyTable}
    WHERE
      weighing=${weighingId}
  `);
}

export function convertRefs(refFields: string[]) {
  return async (req: Request, res: Response, next: Next) => {
    forEach(refFields, (refField) =>
      req.body[refField] && req.body[refField].id
        ? (req.body[refField] = req.body[refField].id)
        : delete req.body[refField]
    );

    next();
  };
}

export function convertDates(dateFields: string[]) {
  return async (req: Request, res: Response, next: Next) => {
    forEach(dateFields, (dateField) =>
      req.body[dateField]
        ? (req.body[dateField] = getSQLDate(req.body[dateField], false))
        : delete req.body[dateField]
    );

    next();
  };
}

export function getWeighbridgeFilter(user: User, idField: string) {
  return user.role === "admin"
    ? "1=1"
    : `
      ${idField} IN (${user.weighbridges || 0})
    `;
}

export function buildSearchInfo(buildArray: Array<any>) {
  const build = (buildInfo: any) => {
    const fieldList = buildInfo.fields.split(",");

    var orQuery = "";

    forEach(fieldList, (field: string) => {
      orQuery +=
        (orQuery ? " OR " : "") + `${field} LIKE '%${buildInfo.value}%'`;
    });

    if (buildInfo.value) {
      searchQuery += `${searchQuery ? " AND " : ""}(${orQuery})`;
    }
  };

  var searchQuery = "";

  forEach(buildArray, (buildInfo: any) => build(buildInfo));

  return searchQuery;
}

export function checkUser() {
  return async (req: Request, res: Response, next: Next) => {
    const user = get(req, "user");

    if (
      !(user?.role === "admin" || String(user?._id) === String(req.params.id))
    ) {
      return next(new restifyErrors.InvalidCredentialsError());
    }

    next();
  };
}

export function checkConnectKey() {
  return (req: Request, res: Response, next: Next) => {
    var connectKey = req.header("Connect-Key");

    if (connectKey !== config.connectKey) {
      return next(new restifyErrors.UnauthorizedError());
    }

    next();
  };
}

export function getErpAccessToken() {
  return (req: Request, res: Response, next: Next) => {
    /*const now = moment(new Date());
    const end = moment(config.erpAccessTokenGeneratedAt);
    const duration = moment.duration(now.diff(end));
    const minutes = duration.asMinutes();

    if (minutes < +config.erpAccessTokenTimeout) {
      return next();
    }

    config.erpReconnectNextTime = true;*/

    got
      .post(config.erpServiceUrl, {
        pathname: "api/v1/token",
        responseType: "json",
        headers: {
          Authorization: "Basic " + config.erpClientToken,
        },
        form: {
          username: config.erpUsername,
          password: config.erpPassword,
          firmno: +get(req, "firm"),
          grant_type: "password",
        },
      })
      .then((res: any) => {
        //config.erpAccessToken = res.body.access_token;
        //config.erpAccessTokenGeneratedAt = new Date();

        set(req, "erpAccessToken", res.body.access_token);       
        next();
      })
      .catch((error) => 
        next(
          new restifyErrors.InvalidArgumentError(
            i18n.__("invalidValue", "servis bilgileri")
          )
        )
      );
  };
}

export function checkErpDatabase() {
  return (req: Request, res: Response, next: Next) => {
    config.sql
      .connect(config.dbConfig)
      .then(() => next())
      .catch(() =>
        next(
          new restifyErrors.InvalidArgumentError(
            i18n.__("invalidValue", "veritabanı bilgileri")
          )
        )
      );
  };
}

export function getRecords(
  _baseTable: string,
  _tables: string,
  _fields: string,
  _baseSort: any,
  _filter: Function,
  single?: boolean,
  createLog?: boolean
) {
  return async (req: Request, res: Response, next: Next) => {
    const sort = req.query.sort || _baseSort.orderBy;
    const order = req.query.order || _baseSort.order || "asc";
    const p = +(req.query.p || 0);

    const filterStr = setFirmAndPeriod(req, _filter(req));

    var pageSize = +(req.query.pageSize || 50);
    var baseTable = setFirmAndPeriod(req, _baseTable);
    var tables = !_tables ? baseTable : setFirmAndPeriod(req, _tables);

    const totalCount = (
      await config.sql.query(`
          SELECT
            COUNT(*) AS count
          FROM
            ${tables}
          WHERE
            ${filterStr || "1=1"}         
        `)
    ).recordset[0].count;

    if (_baseSort.disablePaging) {
      pageSize = totalCount;
    }

    const result = await config.sql.query(`
      SELECT
        ${_fields}
      FROM
        ${tables}          
      WHERE
        ${filterStr || "1=1"}          
      ORDER BY
        ${sort} ${order}
      OFFSET ${p * pageSize} ROWS FETCH NEXT ${pageSize} ROWS ONLY
    `);

    const recordset = transform(
      result.recordset,
      (result: any, value: any) => {
        if (!req.user.canSeePrices) {
          delete value["price"];
        }

        result.push(deepen(value));
      },
      []
    );

    if (single && createLog) {
      setLog(baseTable, get(recordset[0], "id"), req, LogOperationType.Create);
    }

    res.setHeader("X-Total-Count", totalCount);
    res.json(single ? recordset[0] : recordset);
  };
}

export function getRecord(
  table: string,
  fields: string,
  idField: string = "id",
  idValue?: string,
  createLog?: boolean
) {
  return getRecords(
    table,
    "",
    fields,
    { over: idField, orderBy: idField },
    (req: Request) => {
      return `${idField}='${idValue || req.params.id}'`;
    },
    true,
    createLog
  );
}

export function createRecord(
  table: string,
  fields: string,
  uniqueField?: string,
  preSave?: Function
) {
  return (req: Request, res: Response, next: Next) => {
    const insert = (req: Request, res: Response, next: Next) => {
      const fieldList = map(req.body, (value, key) => key).join(",");
      const valueList = map(req.body, (value, key) =>
        value === null ? "null" : `'${value.toString().trimStart().trimEnd()}'`
      ).join(",");

      const uniqueValue = uniqueField ? req.body[uniqueField] : null;

      const convertedTable: string = setFirmAndPeriod(req, table);

      config.sql
        .query(
          `INSERT INTO ${convertedTable} (${fieldList}) VALUES(${valueList})`
        )
        .then(() =>
          uniqueField
            ? getRecord(
                convertedTable,
                fields,
                uniqueField,
                uniqueValue,
                true
              )(req, res, next)
            : res.send()
        )
        .catch((error) => next(new restifyErrors.InternalServerError(error)));
    };

    if (preSave) {
      return preSave(req, res, next, insert);
    }

    insert(req, res, next);
  };
}

export function updateRecord(
  table: string,
  fields: string,
  preSave?: Function,
  idField: string = "id"
) {
  return (req: Request, res: Response, next: Next) => {
    const update = (req: Request, res: Response, next: Next) => {
      const id = req.params.id;
      const updates = map(
        req.body,
        (value, key) =>
          `${key}='${
            value === null ? "" : value.toString().trimStart().trimEnd()
          }'`
      ).join(",");

      const convertedTable: string = setFirmAndPeriod(req, table);

      config.sql
        .query(
          `
            UPDATE
              ${convertedTable}
            SET
              ${updates}
            WHERE
              ${idField}=${id}  
          `
        )
        .then(() => {
          setLog(convertedTable, req.params.id, req, LogOperationType.Update);
          getRecord(convertedTable, fields)(req, res, next);
        })
        .catch((error) => next(new restifyErrors.InternalServerError(error)));
    };

    if (preSave) {
      return preSave(req, res, next, update);
    }

    update(req, res, next);
  };
}

export function deleteRecord(
  table: string,
  preDelete?: Function,
  idField: string = "id"
) {
  return (req: Request, res: Response, next: Next) => {
    const _delete = (req: Request, res: Response, next: Next) => {
      const id = req.params.id;

      const convertedTable: string = setFirmAndPeriod(req, table);

      config.sql
        .query(`DELETE ${convertedTable} WHERE ${idField}='${id}'`)
        .then(() => res.send())
        .catch((error) => next(new restifyErrors.InternalServerError(error)));

      setLog(convertedTable, id, req, LogOperationType.Delete);
    };

    if (preDelete) {
      return preDelete(req, res, next, _delete);
    }

    _delete(req, res, next);
  };
}

const planOrderLotsTable = "Tbl_WB_{FFF}_{DD}_PlanOrderLots";

export function getPlanOrderLotsTable(req: Request) {
  return setFirmAndPeriod(req, planOrderLotsTable);
}

function escapeSqlString(value: any) {
  if (value === null || value === undefined) {
    return "";
  }

  return value.toString().replace(/'/g, "''");
}

export function mapPlanOrderLotRow(row: any) {
  return {
    serilot: {
      slRef: row.slRef,
      slCode: row.slCode,
      slName: row.slName,
      sltRef: row.sltRef,
      stFicheRef: row.stFicheRef,
      stTransRef: row.stTransRef,
      remUnitAmount: row.serilotRemUnitAmount,
      lineUnit: row.lineUnit,
      lineUnitCode: row.lineUnitCode,
      remAmount: row.serilotRemAmount,
      mainUnit: row.mainUnit,
      mainUnitCode: row.mainUnitCode,
      uInfo1: row.uInfo1,
      uInfo2: row.uInfo2,
    },
    remAmount: row.remAmount,
    remUnitAmount: row.remUnitAmount,
  };
}

export async function fetchPlanOrderLotsByPlan(req: Request, planId: number) {
  return (
    await config.sql.query(`
      SELECT
        id,
        [plan] AS planId,
        [order] AS orderId,
        slRef,
        sltRef,
        stFicheRef,
        stTransRef,
        remAmount,
        remUnitAmount,
        serilotRemAmount,
        serilotRemUnitAmount,
        lineUnit,
        mainUnit,
        uInfo1,
        uInfo2,
        slCode,
        slName,
        lineUnitCode,
        mainUnitCode
      FROM
        ${getPlanOrderLotsTable(req)}
      WHERE
        [plan]=${planId}
      ORDER BY
        id
    `)
  ).recordset;
}

export function attachPlanOrderLotsToRecords(records: any[], lots: any[]) {
  const lotsByOrder = transform(
    lots,
    (result: any, lot: any) => {
      const orderId = +lot.orderId;

      if (!result[orderId]) {
        result[orderId] = [];
      }

      result[orderId].push(mapPlanOrderLotRow(lot));
    },
    {}
  );

  forEach(records, (record: any) => {
    if (record.item?.tracked) {
      record.item.lots = lotsByOrder[+record.id] || [];
    }
  });

  return records;
}

export async function fetchPlanOrderLotsForOrder(
  req: Request,
  planId: number,
  orderId: number
) {
  return (
    await fetchPlanOrderLotsByPlan(req, planId)
  )
    .filter((lot: any) => +lot.orderId === +orderId)
    .map(mapPlanOrderLotRow);
}

export function buildPlanOrderResponse(order: any, lots: any[]) {
  if (!order?.item?.tracked) {
    return order;
  }

  return {
    ...order,
    item: {
      ...order.item,
      lots,
    },
  };
}

export function toLineUnitQuantity(
  mainUnitQty: number,
  uInfo1: number,
  uInfo2: number
) {
  if (!+uInfo2) {
    return mainUnitQty;
  }

  return (+mainUnitQty * +uInfo1) / +uInfo2;
}

export function toMainUnitQuantity(
  lineUnitQty: number,
  uInfo1: number,
  uInfo2: number
) {
  if (!+uInfo1) {
    return lineUnitQty;
  }

  return (+lineUnitQty * +uInfo2) / +uInfo1;
}

export function hasDifferentSerilotLineUnit(serilot: any) {
  const lineUnit = +serilot.lineUnit || 0;
  const mainUnit = +serilot.mainUnit || 0;
  const lineUnitCode = serilot.lineUnitCode || "";
  const mainUnitCode = serilot.mainUnitCode || "";

  return (
    (lineUnit && mainUnit && lineUnit !== mainUnit) ||
    (lineUnitCode && mainUnitCode && lineUnitCode !== mainUnitCode)
  );
}

export function resolveSerilotQuantities(serilot: any, lot: any) {
  const uInfo1 = +serilot.uInfo1 || 1;
  const uInfo2 = +serilot.uInfo2 || 1;
  const mainUnitCode = serilot.mainUnitCode || serilot.lineUnitCode || "";
  const differentLineUnit = hasDifferentSerilotLineUnit(serilot);

  let muQuantity = +lot.remAmount || 0;

  if (!muQuantity && +lot.remUnitAmount) {
    muQuantity = differentLineUnit
      ? toMainUnitQuantity(+lot.remUnitAmount, uInfo1, uInfo2)
      : +lot.remUnitAmount;
  }

  const quantity = muQuantity;
  const outputUInfo1 = differentLineUnit ? 1 : uInfo1;
  const outputUInfo2 = differentLineUnit ? 1 : uInfo2;
  const sourceQuantity = differentLineUnit
    ? +lot.remUnitAmount ||
      (+muQuantity ? toLineUnitQuantity(muQuantity, uInfo1, uInfo2) : 0)
    : muQuantity;

  return {
    quantity,
    muQuantity,
    sourceQuantity,
    unitCode: mainUnitCode,
    uInfo1: outputUInfo1,
    uInfo2: outputUInfo2,
  };
}

export function resolveDispatchLineFromLots(
  lots: any[],
  fallbackLine: { unitCode: string; uInfo1: number; uInfo2: number }
) {
  const lotQuantities = lots.map((lot) =>
    resolveSerilotQuantities(lot.serilot || lot, lot)
  );

  const first = lotQuantities[0];
  const totalQuantity = lotQuantities.reduce(
    (sum, item) => sum + item.quantity,
    0
  );

  return {
    quantity: totalQuantity,
    unitCode: first?.unitCode || fallbackLine.unitCode,
    uInfo1: first?.uInfo1 || fallbackLine.uInfo1,
    uInfo2: first?.uInfo2 || fallbackLine.uInfo2,
  };
}

export function consolidatePlanOrdersByOrder(planOrders: any[]) {
  const byOrder = new Map<number, any>();

  for (const planOrder of planOrders) {
    const orderId = +planOrder.order;

    if (!byOrder.has(orderId)) {
      byOrder.set(orderId, planOrder);
    }
  }

  return Array.from(byOrder.values());
}

export function buildLogoSlDetails(lots: any[], sourceWh: number) {
  if (!lots?.length) {
    return undefined;
  }

  return {
    items: lots.map((lot) => {
      const serilot = lot.serilot || lot;
      const { quantity, muQuantity, sourceQuantity, unitCode, uInfo1, uInfo2 } =
        resolveSerilotQuantities(serilot, lot);

      return {
        // Logo: 1 = Lot, 2 = Seri
        SL_TYPE: 1,
        SL_CODE: serilot.slCode,
        SL_NAME: serilot.slName,
        SLREF: serilot.slRef,
        SOURCE_SLT_REFERENCE: serilot.sltRef,
        SOURCE_MT_REFERENCE: serilot.stTransRef,
        SOURCE_QUANTITY: sourceQuantity,
        IOCODE: 1,
        SOURCE_WH: sourceWh,
        QUANTITY: quantity,
        MU_QUANTITY: muQuantity,
        UNIT_CODE: unitCode,
        UNIT_CONV1: uInfo1,
        UNIT_CONV2: uInfo2,
        ORGLINKREF: 0,
      };
    }),
  };
}

export async function replacePlanOrderLots(
  req: Request,
  planId: number,
  orderId: number,
  tracked: boolean,
  lots?: any[]
) {
  const table = getPlanOrderLotsTable(req);

  await config.sql.query(`
    DELETE FROM
      ${table}
    WHERE
      [plan]=${planId} AND
      [order]=${orderId}
  `);

  if (!tracked || !lots?.length) {
    return;
  }

  for (const lot of lots) {
    const serilot = lot.serilot || {};

    await config.sql.query(`
      INSERT INTO
        ${table}
        (
          [plan],
          [order],
          slRef,
          sltRef,
          stFicheRef,
          stTransRef,
          remAmount,
          remUnitAmount,
          serilotRemAmount,
          serilotRemUnitAmount,
          lineUnit,
          mainUnit,
          uInfo1,
          uInfo2,
          slCode,
          slName,
          lineUnitCode,
          mainUnitCode
        )
        VALUES (
          ${planId},
          ${orderId},
          ${serilot.slRef || 0},
          ${serilot.sltRef || 0},
          ${serilot.stFicheRef ?? "NULL"},
          ${serilot.stTransRef ?? "NULL"},
          ${lot.remAmount || 0},
          ${lot.remUnitAmount || 0},
          ${serilot.remAmount ?? "NULL"},
          ${serilot.remUnitAmount ?? "NULL"},
          ${serilot.lineUnit ?? "NULL"},
          ${serilot.mainUnit ?? "NULL"},
          ${serilot.uInfo1 ?? "NULL"},
          ${serilot.uInfo2 ?? "NULL"},
          N'${escapeSqlString(serilot.slCode)}',
          N'${escapeSqlString(serilot.slName)}',
          N'${escapeSqlString(serilot.lineUnitCode)}',
          N'${escapeSqlString(serilot.mainUnitCode)}'
        )
    `);
  }
}

export async function deletePlanOrderLotsByPlan(req: Request, planId: number) {
  await config.sql.query(`
    DELETE FROM
      ${getPlanOrderLotsTable(req)}
    WHERE
      [plan]=${planId}
  `);
}

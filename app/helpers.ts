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

export function setFirmAndPeriod(query: string) {
  return query
    ? query
        .replace(/{FFF}/g, config.erpFirmNr)
        .replace(/{DD}/g, config.erpPeriodNr)
    : "";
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
  const weighingsTableName = setFirmAndPeriod("Tbl_WB_{FFF}_{DD}_Weighings");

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
    const now = moment(new Date());
    const end = moment(config.erpAccessTokenGeneratedAt);
    const duration = moment.duration(now.diff(end));
    const minutes = duration.asMinutes();

    if (minutes < config.erpAccessTokenTimeout) {
      return next();
    }

    config.erpReconnectNextTime = true;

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
          firmno: config.erpFirmNr,
          grant_type: "password",
        },
      })
      .then((res: any) => {
        config.erpAccessToken = res.body.access_token;
        config.erpAccessTokenGeneratedAt = new Date();

        next();
      })
      .catch(() =>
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
  baseTable: string,
  tables: string,
  fields: string,
  baseSort: any,
  filter: Function,
  single?: boolean,
  createLog?: boolean
) {
  return async (req: Request, res: Response, next: Next) => {
    const sort = req.query.sort || baseSort.orderBy;
    const order = req.query.order || baseSort.order || "asc";
    const p = +(req.query.p || 0);

    const filterStr = setFirmAndPeriod(filter(req));

    var pageSize = +(req.query.pageSize || 50);

    baseTable = setFirmAndPeriod(baseTable);

    tables = !tables ? baseTable : setFirmAndPeriod(tables);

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

    if (baseSort.disablePaging) {
      pageSize = totalCount;
    }

    const result = await config.sql.query(`
        SELECT
          *
        FROM (
          SELECT
            ${fields},           
            ROW_NUMBER() OVER(ORDER BY ${baseSort.over}) AS rowNr
          FROM
            ${tables}          
          WHERE
            ${filterStr || "1=1"}          
        ) AS t
        WHERE
          rowNr BETWEEN ${p * pageSize + 1} AND ${p * pageSize + pageSize}
        ORDER BY
          ${sort} ${order}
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
    const insert = () => {
      const fieldList = map(req.body, (value, key) => key).join(",");
      const valueList = map(req.body, (value, key) =>
        value === null ? "null" : `'${value.toString().trimStart().trimEnd()}'`
      ).join(",");

      const uniqueValue = uniqueField ? req.body[uniqueField] : null;

      table = setFirmAndPeriod(table);

      config.sql
        .query(`INSERT INTO ${table} (${fieldList}) VALUES(${valueList})`)
        .then(() =>
          uniqueField
            ? getRecord(
                table,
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
      return preSave(req, next, insert);
    }

    insert();
  };
}

export function updateRecord(
  table: string,
  fields: string,
  preSave?: Function,
  idField: string = "id"
) {
  return (req: Request, res: Response, next: Next) => {
    const update = () => {
      const id = req.params.id;
      const updates = map(
        req.body,
        (value, key) =>
          `${key}='${
            value === null ? "" : value.toString().trimStart().trimEnd()
          }'`
      ).join(",");

      table = setFirmAndPeriod(table);

      config.sql
        .query(
          `
            UPDATE
              ${table}
            SET
              ${updates}
            WHERE
              ${idField}=${id}  
          `
        )
        .then(() => {
          setLog(table, req.params.id, req, LogOperationType.Update);
          getRecord(table, fields)(req, res, next);
        })
        .catch((error) => next(new restifyErrors.InternalServerError(error)));
    };

    if (preSave) {
      return preSave(req, next, update);
    }

    update();
  };
}

export function deleteRecord(
  table: string,
  preDelete?: Function,
  idField: string = "id"
) {
  return (req: Request, res: Response, next: Next) => {
    const _delete = () => {
      const id = req.params.id;

      config.sql
        .query(`DELETE ${setFirmAndPeriod(table)} WHERE ${idField}='${id}'`)
        .then(() => res.send())
        .catch((error) => next(new restifyErrors.InternalServerError(error)));

      setLog(table, id, req, LogOperationType.Delete);
    };

    if (preDelete) {
      return preDelete(req, next, _delete);
    }

    _delete();
  };
}

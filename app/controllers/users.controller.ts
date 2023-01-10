import i18n from "i18n";
import crypto from "crypto";
import jwt from "jsonwebtoken";
import { lowerFirst, upperFirst, pick, merge, set, map } from "lodash";

import { Request, Response, Next } from "restify";

import restifyErrors from "restify-errors";

import User from "../models/user.model";
import SyncInfo from "../models/sync-info.model";

import config from "../config";

import {
  getRecords,
  getRecord,
  createRecord,
  updateRecord,
  deleteRecord,
} from "../helpers";

const baseTable = "Tbl_WB_Users";
const baseFields =
  "id,username,email,name,role,inactive,canSeePrices,weighbridges";

function authenticate(user: User, password: string, callback: Function) {
  if (!callback) {
    return user.password === encryptPassword(user, password);
  }

  encryptPassword(user, password, (err: Error, pwdGen: string) => {
    if (err) {
      return callback(err);
    }

    callback(null, user.password === pwdGen);
  });
}

function makeSalt(...args: any[]) {
  const defaultByteSize = 16;

  let byteSize;
  let callback: Function;

  if (typeof args[0] === "function") {
    callback = args[0];
    byteSize = defaultByteSize;
  } else if (typeof args[1] === "function") {
    callback = args[1];
  } else {
    throw new Error(i18n.__("missingParameter", i18n.__("callback")));
  }

  if (!byteSize) {
    byteSize = defaultByteSize;
  }

  return crypto.randomBytes(byteSize, (err, salt) =>
    err ? callback(err) : callback(null, salt.toString("base64"))
  );
}

function encryptPassword(user: User, password: string, callback?: Function) {
  if (!(password && user.salt)) {
    return callback
      ? callback(i18n.__("missingParameter", i18n.__("passwordOrSalt")))
      : null;
  }

  var defaultIterations = 10000;
  var defaultKeyLength = 64;
  var salt = Buffer.from(user.salt, "base64");

  if (!callback) {
    return crypto
      .pbkdf2Sync(password, salt, defaultIterations, defaultKeyLength, "sha256")
      .toString("base64");
  }

  return crypto.pbkdf2(
    password,
    salt,
    defaultIterations,
    defaultKeyLength,
    "sha256",
    (err, key) => (err ? callback(err) : callback(null, key.toString("base64")))
  );
}

function preSave(req: Request, next: Next, cb: Function) {
  const user = req.body;

  if (!user.password) {
    return cb();
  }

  makeSalt((saltErr: Error, salt: string) => {
    set(user, "salt", salt);

    encryptPassword(
      user,
      user.password,
      (encryptErr: Error, hashedPassword: string) => {
        if (!encryptErr) {
          set(user, "password", hashedPassword);
        }

        cb();
      }
    );
  });
}

export function auth() {
  return async (req: Request, res: Response, next: Next) => {
    const { username, password, year } = req.body;

    if (!(username && password)) {
      return next(
        new restifyErrors.MissingParameterError(
          i18n.__("missingParameter", i18n.__("parameter"))
        )
      );
    }

    const syncInfo: SyncInfo = (
      await config.sql.query(
        `
          SELECT
            *
          FROM
            Tbl_WB_SyncInfo
          WHERE
            year=${year}
        `
      )
    ).recordset[0];

    if (!syncInfo) {
      return next(
        new restifyErrors.UnauthorizedError(
          i18n.__("notFound", upperFirst(i18n.__("year")))
        )
      );
    }

    const user: User = (
      await config.sql.query(
        `
          SELECT
            *,
            ${syncInfo.year} AS year,
            '${
              ("000" + syncInfo.firmNr).slice(-3) || config.erpFirmNr
            }' AS firmNr,
            '${
              ("00" + syncInfo.periodNr).slice(-2) || config.erpPeriodNr
            }' AS periodNr
          FROM
            Tbl_WB_Users
          WHERE
            inactive=0 AND (
              username='${username}' OR
              email='${username}'
            )
        `
      )
    ).recordset[0];

    if (!user) {
      return next(
        new restifyErrors.UnauthorizedError(
          i18n.__("notFound", upperFirst(i18n.__("user")))
        )
      );
    }

    authenticate(user, password, (authError: Error, authenticated: string) => {
      if (authError) {
        return next(new restifyErrors.ForbiddenError(authError));
      }

      if (!authenticated) {
        return next(
          new restifyErrors.NotAcceptableError(
            i18n.__("invalidValue", lowerFirst(i18n.__("password")))
          )
        );
      }

      let token = jwt.sign(user, config.secret, {
        expiresIn: "30d",
      });

      const { iat, exp } = <any>jwt.decode(token);

      res.send(
        merge(
          pick(
            user,
            "id",
            "name",
            "username",
            "role",
            "year",
            "canSeePrices",
            "weighbridges"
          ),
          {
            iat,
            exp,
            token,
          }
        )
      );
    });
  };
}

export function years() {
  return (req: Request, res: Response, next: Next) => {
    config.sql
      .query(
        `
        SELECT
          year
        FROM
          Tbl_WB_SyncInfo
        ORDER BY
          year
      `
      )
      .then((result: any) =>
        res.send(map(result.recordsets[0], (record: any) => record.year))
      );
  };
}

export function query() {
  return getRecords(
    baseTable,
    baseTable,
    baseFields,
    { over: "id", orderBy: "username" },
    (req: Request) => {
      if (req.query.q) {
        return `
          username LIKE '%${req.query.q}%' OR
          name LIKE '%${req.query.q}%'       
        `;
      }
    }
  );
}

export function detail() {
  return getRecord(baseTable, baseFields);
}

export function insert() {
  return createRecord(baseTable, baseFields, "username", preSave);
}

export function update() {
  return updateRecord(baseTable, baseFields, preSave);
}

export function remove() {
  return deleteRecord(baseTable);
}

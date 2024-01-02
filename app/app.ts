import glob from "glob";
import i18n from "i18n";
import path from "path";
import moment from "moment";
import dotenv from "dotenv";
import restify from "restify";
import unless from "express-unless";

import * as Logger from "bunyan";
import { Router } from "restify-router";
import { Request, Response, Next } from "restify";

import restifyErrors from "restify-errors";
import corsMiddleware from "restify-cors-middleware";

dotenv.config();

import config from "./config";
import User from "./models/user.model";
import { checkErpDatabase } from "./helpers";
import { get, indexOf, lowerFirst, set, split } from "lodash";

const xss = require("xss-clean");
const rjwt = require("restify-jwt-community");

const roleBasedAuth = require("restify-role-based-auth")({
  aclPath: `${__dirname}/config`,
});

const log = Logger.createLogger({
  name: config.appName,
  serializers: restify.bunyan.serializers,
});

const cors = corsMiddleware({
  origins: ["*"],
  allowHeaders: ["Authorization", "Firm", "Period", "X-Total-Count"],
  exposeHeaders: ["Authorization", "Firm", "Period", "X-Total-Count"],
});

const server = restify.createServer({
  name: config.appName,
  version: config.appVersion,
  log,
});

const io = require("socket.io")(server, {
  cors,
  allowEIO3: true,
});

i18n.configure({
  locales: ["tr"],
  register: global,
  objectNotation: true,
  directory: `${__dirname}/locales`,
});

i18n.setLocale("tr");
moment.updateLocale("tr", {});

server.use(restify.plugins.acceptParser(server.acceptable));
server.use(restify.plugins.bodyParser());
server.use(restify.plugins.queryParser());
server.use(restify.plugins.gzipResponse());
server.use(restify.plugins.requestLogger());

roleBasedAuth.unless = unless;

server.use(xss());
server.use(rjwt({ secret: config.secret }).unless(config.openResources));
//server.use(roleBasedAuth.unless(config.openResources));

// @ts-ignore
server.use(i18n.init);

server.pre(cors.preflight);
server.use(cors.actual);

server.pre(restify.plugins.pre.context());

server.pre(checkErpDatabase(), (req: Request, res: Response, next: Next) => {
  req.log.info({ req }, "REQUEST");

  next();
});

server.get("/public/*", restify.plugins.serveStaticFiles("./public"));

server.use((req: Request, res: Response, next: Next) => {
  const user: User = get(req, "user");
  const firm: string = req.header("Firm");
  const period: string = req.header("Period");

  if (user && +firm) {
    const firms: Array<string> = split(user?.firms!, ",");

    if (indexOf(firms, firm) === -1) {
      return next(
        new restifyErrors.BadRequestError(
          i18n.__("invalidValue", lowerFirst(i18n.__("firm")))
        )
      );
    }

    set(req, "firm", firm);
    set(req, "period", period);
  }

  next();
});

glob.sync(`${__dirname}/routes/**/*.{ts,js}`).forEach((file) => {
  import(path.resolve(file)).then((router) =>
    (router.default as Router).applyRoutes(server)
  );
});

server.listen(config.port, () =>
  console.log("%s listening at %s", server.name, server.url)
);

io.on("connection", (socket: any) => {
  socket.on("joinUser", function (user: User) {
    if (user && user.role) {
      socket.join(user.role);
    }
  });

  socket.on("leaveUser", function (user: User) {
    socket.leave(user.role);
  });

  socket.on("joinWeighbridge", function (id: number) {
    socket.join(`weighbridge_${id}`);
  });

  socket.on("leaveWeighbridge", function (id: number) {
    socket.leave(`weighbridge_${id}`);
  });
});

export default { io };

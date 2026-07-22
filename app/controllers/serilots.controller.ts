import { Request } from "restify";

import { getRecords } from "../helpers";

const baseTable = "LG_{FFF}_{DD}_SLTRANS AS SLT";

const tables = `
  ${baseTable},
  LG_{FFF}_ITEMS AS IT,
  LG_{FFF}_UNITSETL AS ULM,
  LG_{FFF}_UNITSETL AS ULL,
  LG_{FFF}_{DD}_SERILOTN AS SLN,
  LG_{FFF}_{DD}_STLINE AS STL
  LEFT OUTER JOIN
    LG_{FFF}_VARIANT AS VRNT
      ON VRNT.LOGICALREF=STL.VARIANTREF AND ISNULL(STL.VARIANTREF, 0)>0
`;

const fields = `
  SLN.LOGICALREF AS slRef,
  SLN.CODE AS slCode,
  SLN.NAME AS slName,
  SLT.LOGICALREF AS sltRef,
  SLT.STFICHEREF AS stFicheRef,
  SLT.STTRANSREF AS stTransRef,
  SLT.REMLNUNITAMNT AS remUnitAmount,
  SLT.UOMREF AS lineUnit,
  ULL.CODE AS lineUnitCode,
  SLT.REMAMOUNT AS remAmount,
  ULM.LOGICALREF AS mainUnit,
  ULM.CODE AS mainUnitCode,
  SLT.UINFO1 AS uInfo1,
  SLT.UINFO2 AS uInfo2,
  ISNULL(STL.VARIANTREF, 0) AS variantRef,
  VRNT.CODE AS variantCode,
  VRNT.NAME AS variantName
`;

const condition = `
  SLT.IOCODE=1 AND
  SLT.INTRANSREF=0 AND
  SLT.REMAMOUNT>0 AND
  SLT.SLREF=SLN.LOGICALREF AND
  SLT.STTRANSREF=STL.LOGICALREF AND
  ULM.MAINUNIT=1 AND
  ULM.UNITSETREF=IT.UNITSETREF AND
  ULL.LOGICALREF=SLT.UOMREF AND
  SLN.ITEMREF=IT.LOGICALREF
`;

const sort = {
  over: "SLN.CODE",
  orderBy: "slCode",
};

export function query() {
  return getRecords(baseTable, tables, fields, sort, (req: Request) => {
    var filter = condition;

    if (+req.query.itemRef) {
      filter = `
        ${filter} AND
          IT.LOGICALREF=${req.query.itemRef}
      `;
    }

    if (req.query.variantRef !== undefined && req.query.variantRef !== "") {
      if (+req.query.variantRef > 0) {
        filter = `
          ${filter} AND
            STL.VARIANTREF=${req.query.variantRef}
        `;
      } else {
        filter = `
          ${filter} AND
            ISNULL(STL.VARIANTREF, 0)=0
        `;
      }
    }

    if (req.query.q) {
      filter = `
        ${filter} AND (
          SLN.CODE LIKE '%${req.query.q}%' OR
          SLN.NAME LIKE '%${req.query.q}%'
        )
      `;
    }

    return filter;
  });
}

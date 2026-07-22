-- Firma ve dönem bazlı plan sipariş lot tablosu.
-- {FFF} ve {DD} değerlerini ilgili firma/dönem kodlarıyla değiştirin.
CREATE TABLE Tbl_WB_{FFF}_{DD}_PlanOrderLots (
    id INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
    [plan] INT NOT NULL,
    [order] INT NOT NULL,
    slRef INT NOT NULL,
    sltRef INT NOT NULL,
    stFicheRef INT NULL,
    stTransRef INT NULL,
    remAmount FLOAT NOT NULL,
    remUnitAmount FLOAT NOT NULL,
    serilotRemAmount FLOAT NULL,
    serilotRemUnitAmount FLOAT NULL,
    lineUnit INT NULL,
    mainUnit INT NULL,
    uInfo1 FLOAT NULL,
    uInfo2 FLOAT NULL,
    slCode NVARCHAR(50) NULL,
    slName NVARCHAR(255) NULL,
    lineUnitCode NVARCHAR(20) NULL,
    mainUnitCode NVARCHAR(20) NULL,
    CONSTRAINT UQ_WB_{FFF}_{DD}_PlanOrderLots_plan_order_sltRef
        UNIQUE ([plan], [order], sltRef)
);

CREATE INDEX IX_WB_{FFF}_{DD}_PlanOrderLots_plan_order
    ON Tbl_WB_{FFF}_{DD}_PlanOrderLots ([plan], [order]);

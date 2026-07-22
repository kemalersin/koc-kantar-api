-- Firma ve dönem bazlı tartım geçmişi tablosu.
-- {FFF} ve {DD} değerlerini ilgili firma/dönem kodlarıyla değiştirin.
CREATE TABLE Tbl_WB_{FFF}_{DD}_WeighingHistories (
    id INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
    weighing INT NOT NULL,
    firstWeight FLOAT NOT NULL,
    secondWeight FLOAT NOT NULL,
    secondWeightDate DATETIME NOT NULL,
    notes NVARCHAR(MAX) NULL,
    [user] INT NULL,
    isManual BIT NOT NULL CONSTRAINT DF_WB_{FFF}_{DD}_WeighingHistories_isManual DEFAULT 0
);

CREATE INDEX IX_WB_{FFF}_{DD}_WeighingHistories_weighing
    ON Tbl_WB_{FFF}_{DD}_WeighingHistories (weighing);

INSERT INTO fuel_types (name,price_per_litre) VALUES ('Petrol',104.50),('Diesel',92.30),('Premium',112.80);
INSERT INTO tanks (name,fuel_type_id,capacity_litres,current_litres) VALUES
 ('Tank 1',1,20000,12000),('Tank 2',2,20000,15000),('Tank 3',3,10000,6000);
INSERT INTO nozzles (label,tank_id) VALUES
 ('Pump 1 - Nozzle A',1),('Pump 1 - Nozzle B',2),('Pump 2 - Nozzle A',1),('Pump 2 - Nozzle B',3);

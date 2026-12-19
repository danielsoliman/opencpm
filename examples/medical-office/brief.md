# Medical Office Building: schedule handoff

Project start and data date: 2027-05-03. Nothing has started. 201 activities.

## Calendars

- **Standard 5-Day** (the project default): Monday to Friday, 07:00-11:00 and 12:00-16:00, 8 hours a day. Holidays: 2027-05-31 (Memorial Day), 2027-07-05 (Independence Day (observed)), 2027-09-06 (Labor Day), 2027-11-25 (Thanksgiving), 2027-11-26 (Day after Thanksgiving), 2027-12-24 (Christmas (observed)), 2027-12-31 (New Year's Day (observed)), 2028-01-17 (MLK Day), 2028-05-29 (Memorial Day), 2028-07-04 (Independence Day), 2028-09-04 (Labor Day).
- **Sitework 6-Day**: Monday to Saturday, 07:00-12:00 and 12:30-17:30, 10 hours a day. Holidays: 2027-05-31 (Memorial Day), 2027-07-05 (Independence Day (observed)), 2027-09-06 (Labor Day), 2027-11-25 (Thanksgiving), 2027-12-24 (Christmas (observed)), 2027-12-31 (New Year's Day (observed)), 2028-05-29 (Memorial Day), 2028-07-04 (Independence Day), 2028-09-04 (Labor Day).
- **Concrete Cure 7-Day**: every day, 00:00-24:00, 24 hours a day. No holidays.

A duration in days means that many of the activity's own calendar's days (6d on the 6-Day calendar is 60 work hours).

## Schedule options (P6 Schedule Options)

- Calendar for relationship lag: Predecessor Activity Calendar. A lag in days uses the predecessor's hours per day.
- Total float is finish float (late finish minus early finish), in work hours on the activity's own calendar.
- Critical activities: total float less than or equal to 0.
- No progress, no other constraints than those listed.
- A start falls at the beginning of a work period (07:00 on the 5-Day calendar) and a finish at the end of one (16:00), the way P6 shows them.

## Activities

Predecessors are written as `ID TYPE[+lag]`: `A1010 SS+2d` is start to start with a 2-day lag.

| ID | Name | Type | Duration | Calendar | Predecessors | Constraint |
|---|---|---|---|---|---|---|
| M1000 | Notice to Proceed | Milestone (start) |  | Standard 5-Day |  |  |
| P1100 | Submit Structural Steel Shop Drawings | Activity | 10d | Standard 5-Day | M1000 FS |  |
| P1101 | Review Structural Steel Shop Drawings | Activity | 10d | Standard 5-Day | P1100 FS |  |
| P1102 | Fabricate Structural Steel | Activity | 25d | Standard 5-Day | P1101 FS |  |
| P1103 | Deliver Structural Steel | Activity | 1d | Standard 5-Day | P1102 FS | Start On or After 2027-07-12 |
| P1110 | Submit Elevators Shop Drawings | Activity | 12d | Standard 5-Day | M1000 FS |  |
| P1111 | Review Elevators Shop Drawings | Activity | 10d | Standard 5-Day | P1110 FS |  |
| P1112 | Fabricate Elevators | Activity | 60d | Standard 5-Day | P1111 FS |  |
| P1113 | Deliver Elevators | Activity | 1d | Standard 5-Day | P1112 FS |  |
| P1120 | Submit Switchgear Shop Drawings | Activity | 14d | Standard 5-Day | M1000 FS |  |
| P1121 | Review Switchgear Shop Drawings | Activity | 10d | Standard 5-Day | P1120 FS |  |
| P1122 | Fabricate Switchgear | Activity | 45d | Standard 5-Day | P1121 FS |  |
| P1123 | Deliver Switchgear | Activity | 1d | Standard 5-Day | P1122 FS |  |
| P1130 | Submit Air Handling Units Shop Drawings | Activity | 10d | Standard 5-Day | M1000 FS |  |
| P1131 | Review Air Handling Units Shop Drawings | Activity | 10d | Standard 5-Day | P1130 FS |  |
| P1132 | Fabricate Air Handling Units | Activity | 40d | Standard 5-Day | P1131 FS |  |
| P1133 | Deliver Air Handling Units | Activity | 1d | Standard 5-Day | P1132 FS |  |
| P1140 | Submit Curtain Wall Shop Drawings | Activity | 12d | Standard 5-Day | M1000 FS |  |
| P1141 | Review Curtain Wall Shop Drawings | Activity | 10d | Standard 5-Day | P1140 FS |  |
| P1142 | Fabricate Curtain Wall | Activity | 35d | Standard 5-Day | P1141 FS |  |
| P1143 | Deliver Curtain Wall | Activity | 1d | Standard 5-Day | P1142 FS |  |
| P1150 | Submit Generator Shop Drawings | Activity | 14d | Standard 5-Day | M1000 FS |  |
| P1151 | Review Generator Shop Drawings | Activity | 10d | Standard 5-Day | P1150 FS |  |
| P1152 | Fabricate Generator | Activity | 50d | Standard 5-Day | P1151 FS |  |
| P1153 | Deliver Generator | Activity | 1d | Standard 5-Day | P1152 FS |  |
| S1010 | Mobilize | Activity | 3d | Sitework 6-Day | M1000 FS |  |
| S1020 | Clear and Grub | Activity | 4d | Sitework 6-Day | S1010 FS |  |
| S1030 | Mass Excavation | Activity | 8d | Sitework 6-Day | S1020 SS+2d |  |
| S1040 | Underground Storm Drainage | Activity | 10d | Sitework 6-Day | S1030 SS+4d |  |
| S1050 | Underground Water and Sewer | Activity | 7d | Sitework 6-Day | S1030 FS |  |
| S1060 | Building Pad Prep | Activity | 5d | Sitework 6-Day | S1030 FS |  |
| S1070 | Site Electrical Duct Bank | Activity | 6d | Sitework 6-Day | S1050 SS+2d |  |
| F2010 | Excavate Footings Area A | Activity | 4d | Standard 5-Day | S1060 FS |  |
| F2020 | Form and Rebar Footings Area A | Activity | 5d | Standard 5-Day | F2010 SS+2d |  |
| F2030 | Pour Footings Area A | Activity | 1d | Standard 5-Day | F2020 FS |  |
| F2040 | Cure Footings Area A | Activity | 3d | Concrete Cure 7-Day | F2030 FS |  |
| F2050 | Underslab Plumbing Area A | Activity | 5d | Standard 5-Day | F2030 FS, S1050 FS |  |
| F2060 | Underslab Electrical Area A | Activity | 3d | Standard 5-Day | F2050 SS+2d, S1070 FS |  |
| F2070 | Slab Prep and Vapor Barrier Area A | Activity | 3d | Standard 5-Day | F2050 FS, F2060 FS, F2040 FS |  |
| F2080 | Pour Slab on Grade Area A | Activity | 1d | Standard 5-Day | F2070 FS |  |
| F2090 | Cure Slab on Grade Area A | Activity | 7d | Concrete Cure 7-Day | F2080 FS |  |
| F2110 | Excavate Footings Area B | Activity | 4d | Standard 5-Day | F2010 FS |  |
| F2120 | Form and Rebar Footings Area B | Activity | 5d | Standard 5-Day | F2110 SS+2d, F2020 FS |  |
| F2130 | Pour Footings Area B | Activity | 1d | Standard 5-Day | F2120 FS |  |
| F2140 | Cure Footings Area B | Activity | 3d | Concrete Cure 7-Day | F2130 FS |  |
| F2150 | Underslab Plumbing Area B | Activity | 5d | Standard 5-Day | F2130 FS, F2050 FS |  |
| F2160 | Underslab Electrical Area B | Activity | 3d | Standard 5-Day | F2150 SS+2d, F2060 FS |  |
| F2170 | Slab Prep and Vapor Barrier Area B | Activity | 3d | Standard 5-Day | F2150 FS, F2160 FS, F2140 FS |  |
| F2180 | Pour Slab on Grade Area B | Activity | 1d | Standard 5-Day | F2170 FS, F2080 FS |  |
| F2190 | Cure Slab on Grade Area B | Activity | 7d | Concrete Cure 7-Day | F2180 FS |  |
| F2210 | Excavate Footings Area C | Activity | 4d | Standard 5-Day | F2110 FS |  |
| F2220 | Form and Rebar Footings Area C | Activity | 5d | Standard 5-Day | F2210 SS+2d, F2120 FS |  |
| F2230 | Pour Footings Area C | Activity | 1d | Standard 5-Day | F2220 FS |  |
| F2240 | Cure Footings Area C | Activity | 3d | Concrete Cure 7-Day | F2230 FS |  |
| F2250 | Underslab Plumbing Area C | Activity | 5d | Standard 5-Day | F2230 FS, F2150 FS |  |
| F2260 | Underslab Electrical Area C | Activity | 3d | Standard 5-Day | F2250 SS+2d, F2160 FS |  |
| F2270 | Slab Prep and Vapor Barrier Area C | Activity | 3d | Standard 5-Day | F2250 FS, F2260 FS, F2240 FS |  |
| F2280 | Pour Slab on Grade Area C | Activity | 1d | Standard 5-Day | F2270 FS, F2180 FS |  |
| F2290 | Cure Slab on Grade Area C | Activity | 7d | Concrete Cure 7-Day | F2280 FS |  |
| T3010 | Erect Structural Steel Level 2 | Activity | 8d | Standard 5-Day | P1103 FS, F2040 FS, F2140 FS, F2240 FS |  |
| T3020 | Plumb, Bolt and Weld Level 2 | Activity | 6d | Standard 5-Day | T3010 FF+3d |  |
| T3030 | Install Metal Deck Level 2 | Activity | 5d | Standard 5-Day | T3010 SS+4d |  |
| T3040 | Install Shear Studs and Edge Forms Level 2 | Activity | 3d | Standard 5-Day | T3030 FS, T3020 FS |  |
| T3050 | Pour Concrete Deck Level 2 | Activity | 1d | Standard 5-Day | T3040 FS |  |
| T3060 | Cure Concrete Deck Level 2 | Activity | 7d | Concrete Cure 7-Day | T3050 FS |  |
| T3110 | Erect Structural Steel Level 3 | Activity | 8d | Standard 5-Day | T3010 FS |  |
| T3120 | Plumb, Bolt and Weld Level 3 | Activity | 6d | Standard 5-Day | T3110 FF+3d |  |
| T3130 | Install Metal Deck Level 3 | Activity | 5d | Standard 5-Day | T3110 SS+4d |  |
| T3140 | Install Shear Studs and Edge Forms Level 3 | Activity | 3d | Standard 5-Day | T3130 FS, T3120 FS |  |
| T3150 | Pour Concrete Deck Level 3 | Activity | 1d | Standard 5-Day | T3140 FS, T3050 FS |  |
| T3160 | Cure Concrete Deck Level 3 | Activity | 7d | Concrete Cure 7-Day | T3150 FS |  |
| T3210 | Erect Structural Steel Level 4 | Activity | 8d | Standard 5-Day | T3110 FS |  |
| T3220 | Plumb, Bolt and Weld Level 4 | Activity | 6d | Standard 5-Day | T3210 FF+3d |  |
| T3230 | Install Metal Deck Level 4 | Activity | 5d | Standard 5-Day | T3210 SS+4d |  |
| T3240 | Install Shear Studs and Edge Forms Level 4 | Activity | 3d | Standard 5-Day | T3230 FS, T3220 FS |  |
| T3250 | Pour Concrete Deck Level 4 | Activity | 1d | Standard 5-Day | T3240 FS, T3150 FS |  |
| T3260 | Cure Concrete Deck Level 4 | Activity | 7d | Concrete Cure 7-Day | T3250 FS |  |
| T3310 | Erect Structural Steel Roof | Activity | 8d | Standard 5-Day | T3210 FS |  |
| T3320 | Plumb, Bolt and Weld Roof | Activity | 6d | Standard 5-Day | T3310 FF+3d |  |
| T3330 | Install Metal Deck Roof | Activity | 5d | Standard 5-Day | T3310 SS+4d |  |
| T3340 | Install Shear Studs and Edge Forms Roof | Activity | 3d | Standard 5-Day | T3330 FS, T3320 FS |  |
| T3350 | Pour Concrete Deck Roof | Activity | 1d | Standard 5-Day | T3340 FS, T3250 FS |  |
| T3360 | Cure Concrete Deck Roof | Activity | 7d | Concrete Cure 7-Day | T3350 FS |  |
| R4010 | Install Roof Insulation | Activity | 6d | Standard 5-Day | T3360 FS |  |
| R4020 | Install Roof Membrane | Activity | 8d | Standard 5-Day | R4010 SS+2d |  |
| R4030 | Install Roof Flashing and Copings | Activity | 4d | Standard 5-Day | R4020 FF+2d |  |
| E4110 | Exterior Framing and Sheathing North | Activity | 8d | Standard 5-Day | T3320 FS, T3120 SS+3d |  |
| E4120 | Air and Water Barrier North | Activity | 4d | Standard 5-Day | E4110 SS+3d |  |
| E4130 | Install Curtain Wall and Windows North | Activity | 7d | Standard 5-Day | E4120 FS, P1143 FS |  |
| E4140 | Install Exterior Cladding North | Activity | 9d | Standard 5-Day | E4120 FS |  |
| E4210 | Exterior Framing and Sheathing South | Activity | 8d | Standard 5-Day | T3320 FS, E4110 FS |  |
| E4220 | Air and Water Barrier South | Activity | 4d | Standard 5-Day | E4210 SS+3d, E4120 FS |  |
| E4230 | Install Curtain Wall and Windows South | Activity | 7d | Standard 5-Day | E4220 FS, P1143 FS, E4130 FS |  |
| E4240 | Install Exterior Cladding South | Activity | 9d | Standard 5-Day | E4220 FS, E4140 FS |  |
| E4310 | Exterior Framing and Sheathing East | Activity | 8d | Standard 5-Day | T3320 FS, E4210 FS |  |
| E4320 | Air and Water Barrier East | Activity | 4d | Standard 5-Day | E4310 SS+3d, E4220 FS |  |
| E4330 | Install Curtain Wall and Windows East | Activity | 7d | Standard 5-Day | E4320 FS, P1143 FS, E4230 FS |  |
| E4340 | Install Exterior Cladding East | Activity | 9d | Standard 5-Day | E4320 FS, E4240 FS |  |
| E4410 | Exterior Framing and Sheathing West | Activity | 8d | Standard 5-Day | T3320 FS, E4310 FS |  |
| E4420 | Air and Water Barrier West | Activity | 4d | Standard 5-Day | E4410 SS+3d, E4320 FS |  |
| E4430 | Install Curtain Wall and Windows West | Activity | 7d | Standard 5-Day | E4420 FS, P1143 FS, E4330 FS |  |
| E4440 | Install Exterior Cladding West | Activity | 9d | Standard 5-Day | E4420 FS, E4340 FS |  |
| M4900 | Building Dry-In | Milestone (finish) |  | Standard 5-Day | R4030 FS, E4430 FS, E4440 FS |  |
| B5010 | Set Switchgear | Activity | 3d | Standard 5-Day | P1123 FS, F2090 FS |  |
| B5020 | Pull Feeders and Terminate | Activity | 10d | Standard 5-Day | B5010 FS, T3360 FS |  |
| B5030 | Energize Permanent Power | Activity | 1d | Standard 5-Day | B5020 FS | Start On or After 2027-11-15 |
| B5040 | Set Generator | Activity | 2d | Standard 5-Day | P1153 FS, S1070 FS |  |
| B5050 | Set Rooftop Air Handling Units | Activity | 3d | Standard 5-Day | P1133 FS, R4020 FS |  |
| B5060 | Install Elevator 1 | Activity | 25d | Standard 5-Day | P1113 FS, T3360 FS |  |
| B5070 | Install Elevator 2 | Activity | 25d | Standard 5-Day | B5060 SS+10d |  |
| B5080 | Start Up Mechanical Systems | Activity | 5d | Standard 5-Day | B5030 FS, B5050 FS |  |
| I110 | Layout Walls Floor 1 | Activity | 2d | Standard 5-Day | F2090 FS, F2190 FS, F2290 FS, T3060 FS |  |
| I120 | Install Top Track and Wall Framing Floor 1 | Activity | 8d | Standard 5-Day | I110 SS+1d |  |
| I130 | Install Overhead Ductwork Floor 1 | Activity | 7d | Standard 5-Day | I120 SS+3d |  |
| I140 | Install Overhead Plumbing Floor 1 | Activity | 5d | Standard 5-Day | I130 SS+2d |  |
| I150 | Install Overhead Sprinkler Floor 1 | Activity | 5d | Standard 5-Day | I140 SS+2d |  |
| I160 | Install Overhead Electrical Floor 1 | Activity | 6d | Standard 5-Day | I150 SS+2d |  |
| I170 | Rough-In In-Wall MEP Floor 1 | Activity | 7d | Standard 5-Day | I120 FS, I160 SS+2d |  |
| I180 | Above-Ceiling and In-Wall Inspections Floor 1 | Activity | 2d | Standard 5-Day | I130 FS, I140 FS, I150 FS, I160 FS, I170 FS |  |
| I190 | Install Wall Insulation Floor 1 | Activity | 3d | Standard 5-Day | I180 FS |  |
| I1A0 | Hang Drywall Floor 1 | Activity | 7d | Standard 5-Day | I190 SS+1d, M4900 FS |  |
| I1B0 | Tape and Finish Drywall Floor 1 | Activity | 6d | Standard 5-Day | I1A0 SS+3d, I1A0 FF+2d |  |
| I1C0 | Prime Paint Floor 1 | Activity | 3d | Standard 5-Day | I1B0 FS |  |
| I1D0 | Install Ceiling Grid Floor 1 | Activity | 4d | Standard 5-Day | I1C0 FS |  |
| I1E0 | Install Flooring Floor 1 | Activity | 5d | Standard 5-Day | I1C0 FS |  |
| I1F0 | Install Ceiling Tile Floor 1 | Activity | 3d | Standard 5-Day | I1D0 FS, I1H0 SS+2d |  |
| I1G0 | Install Doors and Hardware Floor 1 | Activity | 4d | Standard 5-Day | I1E0 FS |  |
| I1H0 | Trim Out MEP Floor 1 | Activity | 6d | Standard 5-Day | I1D0 SS+2d, B5030 FS |  |
| I1J0 | Install Casework Floor 1 | Activity | 4d | Standard 5-Day | I1E0 FS |  |
| I1K0 | Final Paint Floor 1 | Activity | 3d | Standard 5-Day | I1G0 FS, I1J0 FS, I1F0 FS |  |
| I1L0 | Punch List Floor 1 | Activity | 4d | Standard 5-Day | I1K0 FS |  |
| I210 | Layout Walls Floor 2 | Activity | 2d | Standard 5-Day | I110 FS, T3060 FS, T3160 FS |  |
| I220 | Install Top Track and Wall Framing Floor 2 | Activity | 8d | Standard 5-Day | I210 SS+1d, I120 FS |  |
| I230 | Install Overhead Ductwork Floor 2 | Activity | 7d | Standard 5-Day | I220 SS+3d, I130 FS |  |
| I240 | Install Overhead Plumbing Floor 2 | Activity | 5d | Standard 5-Day | I230 SS+2d, I140 FS |  |
| I250 | Install Overhead Sprinkler Floor 2 | Activity | 5d | Standard 5-Day | I240 SS+2d, I150 FS |  |
| I260 | Install Overhead Electrical Floor 2 | Activity | 6d | Standard 5-Day | I250 SS+2d, I160 FS |  |
| I270 | Rough-In In-Wall MEP Floor 2 | Activity | 7d | Standard 5-Day | I220 FS, I260 SS+2d, I170 FS |  |
| I280 | Above-Ceiling and In-Wall Inspections Floor 2 | Activity | 2d | Standard 5-Day | I230 FS, I240 FS, I250 FS, I260 FS, I270 FS, I180 FS |  |
| I290 | Install Wall Insulation Floor 2 | Activity | 3d | Standard 5-Day | I280 FS, I190 FS |  |
| I2A0 | Hang Drywall Floor 2 | Activity | 7d | Standard 5-Day | I290 SS+1d, I1A0 FS, M4900 FS |  |
| I2B0 | Tape and Finish Drywall Floor 2 | Activity | 6d | Standard 5-Day | I2A0 SS+3d, I2A0 FF+2d, I1B0 FS |  |
| I2C0 | Prime Paint Floor 2 | Activity | 3d | Standard 5-Day | I2B0 FS, I1C0 FS |  |
| I2D0 | Install Ceiling Grid Floor 2 | Activity | 4d | Standard 5-Day | I2C0 FS, I1D0 FS |  |
| I2E0 | Install Flooring Floor 2 | Activity | 5d | Standard 5-Day | I2C0 FS, I1E0 FS |  |
| I2F0 | Install Ceiling Tile Floor 2 | Activity | 3d | Standard 5-Day | I2D0 FS, I2H0 SS+2d, I1F0 FS |  |
| I2G0 | Install Doors and Hardware Floor 2 | Activity | 4d | Standard 5-Day | I2E0 FS, I1G0 FS |  |
| I2H0 | Trim Out MEP Floor 2 | Activity | 6d | Standard 5-Day | I2D0 SS+2d, I1H0 FS |  |
| I2J0 | Install Casework Floor 2 | Activity | 4d | Standard 5-Day | I2E0 FS, I1J0 FS |  |
| I2K0 | Final Paint Floor 2 | Activity | 3d | Standard 5-Day | I2G0 FS, I2J0 FS, I2F0 FS, I1K0 FS |  |
| I2L0 | Punch List Floor 2 | Activity | 4d | Standard 5-Day | I2K0 FS, I1L0 FS |  |
| I310 | Layout Walls Floor 3 | Activity | 2d | Standard 5-Day | I210 FS, T3160 FS, T3260 FS |  |
| I320 | Install Top Track and Wall Framing Floor 3 | Activity | 8d | Standard 5-Day | I310 SS+1d, I220 FS |  |
| I330 | Install Overhead Ductwork Floor 3 | Activity | 7d | Standard 5-Day | I320 SS+3d, I230 FS |  |
| I340 | Install Overhead Plumbing Floor 3 | Activity | 5d | Standard 5-Day | I330 SS+2d, I240 FS |  |
| I350 | Install Overhead Sprinkler Floor 3 | Activity | 5d | Standard 5-Day | I340 SS+2d, I250 FS |  |
| I360 | Install Overhead Electrical Floor 3 | Activity | 6d | Standard 5-Day | I350 SS+2d, I260 FS |  |
| I370 | Rough-In In-Wall MEP Floor 3 | Activity | 7d | Standard 5-Day | I320 FS, I360 SS+2d, I270 FS |  |
| I380 | Above-Ceiling and In-Wall Inspections Floor 3 | Activity | 2d | Standard 5-Day | I330 FS, I340 FS, I350 FS, I360 FS, I370 FS, I280 FS |  |
| I390 | Install Wall Insulation Floor 3 | Activity | 3d | Standard 5-Day | I380 FS, I290 FS |  |
| I3A0 | Hang Drywall Floor 3 | Activity | 7d | Standard 5-Day | I390 SS+1d, I2A0 FS, M4900 FS |  |
| I3B0 | Tape and Finish Drywall Floor 3 | Activity | 6d | Standard 5-Day | I3A0 SS+3d, I3A0 FF+2d, I2B0 FS |  |
| I3C0 | Prime Paint Floor 3 | Activity | 3d | Standard 5-Day | I3B0 FS, I2C0 FS |  |
| I3D0 | Install Ceiling Grid Floor 3 | Activity | 4d | Standard 5-Day | I3C0 FS, I2D0 FS |  |
| I3E0 | Install Flooring Floor 3 | Activity | 5d | Standard 5-Day | I3C0 FS, I2E0 FS |  |
| I3F0 | Install Ceiling Tile Floor 3 | Activity | 3d | Standard 5-Day | I3D0 FS, I3H0 SS+2d, I2F0 FS |  |
| I3G0 | Install Doors and Hardware Floor 3 | Activity | 4d | Standard 5-Day | I3E0 FS, I2G0 FS |  |
| I3H0 | Trim Out MEP Floor 3 | Activity | 6d | Standard 5-Day | I3D0 SS+2d, I2H0 FS |  |
| I3J0 | Install Casework Floor 3 | Activity | 4d | Standard 5-Day | I3E0 FS, I2J0 FS |  |
| I3K0 | Final Paint Floor 3 | Activity | 3d | Standard 5-Day | I3G0 FS, I3J0 FS, I3F0 FS, I2K0 FS |  |
| I3L0 | Punch List Floor 3 | Activity | 4d | Standard 5-Day | I3K0 FS, I2L0 FS |  |
| I410 | Layout Walls Floor 4 | Activity | 2d | Standard 5-Day | I310 FS, T3260 FS, T3360 FS |  |
| I420 | Install Top Track and Wall Framing Floor 4 | Activity | 8d | Standard 5-Day | I410 SS+1d, I320 FS |  |
| I430 | Install Overhead Ductwork Floor 4 | Activity | 7d | Standard 5-Day | I420 SS+3d, I330 FS |  |
| I440 | Install Overhead Plumbing Floor 4 | Activity | 5d | Standard 5-Day | I430 SS+2d, I340 FS |  |
| I450 | Install Overhead Sprinkler Floor 4 | Activity | 5d | Standard 5-Day | I440 SS+2d, I350 FS |  |
| I460 | Install Overhead Electrical Floor 4 | Activity | 6d | Standard 5-Day | I450 SS+2d, I360 FS |  |
| I470 | Rough-In In-Wall MEP Floor 4 | Activity | 7d | Standard 5-Day | I420 FS, I460 SS+2d, I370 FS |  |
| I480 | Above-Ceiling and In-Wall Inspections Floor 4 | Activity | 2d | Standard 5-Day | I430 FS, I440 FS, I450 FS, I460 FS, I470 FS, I380 FS |  |
| I490 | Install Wall Insulation Floor 4 | Activity | 3d | Standard 5-Day | I480 FS, I390 FS |  |
| I4A0 | Hang Drywall Floor 4 | Activity | 7d | Standard 5-Day | I490 SS+1d, I3A0 FS, M4900 FS |  |
| I4B0 | Tape and Finish Drywall Floor 4 | Activity | 6d | Standard 5-Day | I4A0 SS+3d, I4A0 FF+2d, I3B0 FS |  |
| I4C0 | Prime Paint Floor 4 | Activity | 3d | Standard 5-Day | I4B0 FS, I3C0 FS |  |
| I4D0 | Install Ceiling Grid Floor 4 | Activity | 4d | Standard 5-Day | I4C0 FS, I3D0 FS |  |
| I4E0 | Install Flooring Floor 4 | Activity | 5d | Standard 5-Day | I4C0 FS, I3E0 FS |  |
| I4F0 | Install Ceiling Tile Floor 4 | Activity | 3d | Standard 5-Day | I4D0 FS, I4H0 SS+2d, I3F0 FS |  |
| I4G0 | Install Doors and Hardware Floor 4 | Activity | 4d | Standard 5-Day | I4E0 FS, I3G0 FS |  |
| I4H0 | Trim Out MEP Floor 4 | Activity | 6d | Standard 5-Day | I4D0 SS+2d, I3H0 FS |  |
| I4J0 | Install Casework Floor 4 | Activity | 4d | Standard 5-Day | I4E0 FS, I3J0 FS |  |
| I4K0 | Final Paint Floor 4 | Activity | 3d | Standard 5-Day | I4G0 FS, I4J0 FS, I4F0 FS, I3K0 FS |  |
| I4L0 | Punch List Floor 4 | Activity | 4d | Standard 5-Day | I4K0 FS, I3L0 FS |  |
| S1080 | Install Curb and Gutter | Activity | 5d | Sitework 6-Day | S1040 FS, E4140 FS |  |
| S1090 | Pave Parking and Drives | Activity | 6d | Sitework 6-Day | S1080 FS |  |
| S1100 | Landscaping and Irrigation | Activity | 8d | Sitework 6-Day | S1090 SS+3d |  |
| C9010 | Test and Balance | Activity | 8d | Standard 5-Day | B5080 FS, I4H0 FS |  |
| C9020 | Fire Alarm Acceptance Test | Activity | 2d | Standard 5-Day | I4H0 FS, B5030 FS |  |
| C9030 | Elevator Inspection | Activity | 2d | Standard 5-Day | B5070 FS |  |
| C9040 | Commissioning | Activity | 10d | Standard 5-Day | C9010 FS |  |
| C9050 | Fire Marshal Final Inspection | Activity | 1d | Standard 5-Day | C9020 FS, C9030 FS, I1L0 FS, I2L0 FS, I3L0 FS, I4L0 FS |  |
| C9060 | Temporary Certificate of Occupancy | Activity | 3d | Standard 5-Day | C9050 FS, S1100 FS |  |
| M9000 | Substantial Completion | Milestone (finish) |  | Standard 5-Day | C9060 FS, C9040 FS, B5040 FS |  |

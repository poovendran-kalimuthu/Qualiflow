import './config/env.js';
import mongoose from 'mongoose';
import { connectDB } from './config/db.js';
import { User } from './models/User.js';
import { IirCounter, Task } from './models/Task.js';
import { DrnCounter, Ncr, NcrCounter } from './models/Ncr.js';
import { PRIMARY_ADMIN_EMAIL } from './config/rbac.js';
import { hashPassword } from './controllers/authController.js';

const sampleUsers = [
  {
    name: 'Priya Nair',
    email: 'priya.nair@sectorqube.com',
    role: 'QC Manager',
    designation: 'Quality Assurance Manager',
    dateOfJoining: new Date('2024-04-12'),
    lastLoginAt: new Date('2026-11-27T10:15:00Z'),
  },
  {
    name: 'Arun Kumar',
    email: 'arun.kumar@sectorqube.com',
    role: 'QC Engineer',
    designation: 'Senior QC Engineer',
    dateOfJoining: new Date('2025-01-18'),
    lastLoginAt: new Date('2026-11-28T08:30:00Z'),
  },
  {
    name: 'Marcus Chen',
    email: 'marcus.chen@sectorqube.com',
    role: 'QC Engineer',
    designation: 'Supplier Quality Engineer',
    dateOfJoining: new Date('2025-06-05'),
    lastLoginAt: null,
  },
  {
    name: 'Divya Sharma',
    email: 'divya.sharma@sectorqube.com',
    role: 'QC Inspector',
    designation: 'Inward QC Inspector',
    dateOfJoining: new Date('2025-09-22'),
    lastLoginAt: new Date('2026-11-26T14:20:00Z'),
  },
  {
    name: 'Karthik Raja',
    email: 'karthik.raja@sectorqube.com',
    role: 'QC Inspector',
    designation: 'Device Testing Inspector',
    dateOfJoining: new Date('2026-02-10'),
    lastLoginAt: null,
  },
];

function getFinancialYearCode(date = new Date()) {
  const month = date.getMonth();
  const fullYear = date.getFullYear();
  const startYear = (month >= 3 ? fullYear : fullYear - 1) % 100;
  const endYear = (startYear + 1) % 100;
  return `${String(startYear).padStart(2, '0')}-${String(endYear).padStart(2, '0')}`;
}

async function seed() {
  const conn = await connectDB(undefined, { autoReconnect: false });
  if (!conn) {
    process.exit(1);
  }

  await User.findOneAndUpdate(
    { email: PRIMARY_ADMIN_EMAIL },
    {
      $set: {
        email: PRIMARY_ADMIN_EMAIL,
        role: 'Administration',
        authMethods: { emailPassword: true, googleOAuth: true },
      },
      $setOnInsert: {
        name: 'Poovendran Hari',
        designation: 'System Administrator',
        dateOfJoining: new Date(),
        passwordHash: hashPassword('Qualiflow123!'),
      },
    },
    { upsert: true, new: true }
  );

  for (const sampleUser of sampleUsers) {
    await User.findOneAndUpdate(
      { email: sampleUser.email },
      {
        $setOnInsert: {
          ...sampleUser,
          passwordHash: hashPassword('Qualiflow123!'),
          authMethods: { emailPassword: true, googleOAuth: true },
        },
      },
      { upsert: true, new: true }
    );
  }

  // Delete all previous tasks, NCRs, and numbering counters before clean re-seed
  await Task.deleteMany({});
  await Ncr.deleteMany({});
  await IirCounter.deleteMany({});
  await NcrCounter.deleteMany({});
  await DrnCounter.deleteMany({});

  const fy = getFinancialYearCode(new Date());
  const adminUser = await User.findOne({ email: PRIMARY_ADMIN_EMAIL }).lean();
  const managerUser =
    (await User.findOne({ email: 'vignesh@sectorqube.com' }).lean()) ||
    (await User.findOne({ role: 'QC Manager' }).lean()) ||
    adminUser;

  const inspectorDivya = await User.findOne({ email: 'divya.sharma@sectorqube.com' }).lean();
  const inspectorKarthik = await User.findOne({ email: 'karthik.raja@sectorqube.com' }).lean();
  const engineerArun =
    (await User.findOne({ email: 'arun.kumar@sectorqube.com' }).lean()) ||
    (await User.findOne({ role: 'QC Engineer' }).lean()) ||
    managerUser;
  const inspectorViswajit =
    (await User.findOne({ email: 'nmviswajit@gmail.com' }).lean()) || inspectorDivya;
  const inspectorTg =
    (await User.findOne({ email: 'tgdemon01@gmail.com' }).lean()) || inspectorKarthik;

  const adminName = adminUser?.name || 'Poovendran Hari';
  const adminEmail = adminUser?.email || PRIMARY_ADMIN_EMAIL;
  const managerName = managerUser?.name || 'Priya Nair';
  const managerEmail = managerUser?.email || 'priya.nair@sectorqube.com';

  const now = new Date();
  const hoursAgo = (h) => new Date(now.getTime() - h * 60 * 60 * 1000);
  const todayStr = now.toISOString().slice(0, 10);

  // 1. Admin-assigned To Do Task (Task Manager only — not in Approvals > 1. Task)
  await Task.create({
    taskCode: 'TSK-2001',
    title: 'Precision CNC Motor Shaft (MCH-SHF-104)',
    category: 'Inward Inspection',
    subCategory: 'Mechanical components Inward',
    priority: 'High',
    status: 'To Do',
    assignedTo: inspectorDivya.name,
    assignedToEmail: inspectorDivya.email,
    assignedInspectors: [{ name: inspectorDivya.name, email: inspectorDivya.email }],
    assignedBy: adminEmail,
    assignedByName: adminName,
    createdBy: adminEmail,
    description: 'Check shaft concentricity, outer diameter, and keyway tolerances.',
    details: {
      partName: 'Precision CNC Motor Shaft',
      vendorName: 'Apex Precision Metals',
      partNumber: 'MCH-SHF-104',
      grnNumber: 'GRN-2627-0101',
      receivedQty: '100',
    },
  });

  // 2A & 2B. Split Quantity Batch across 2 QC Inspectors (120 + 80 = 200 pcs)
  await Task.create({
    taskCode: 'TSK-2002-1',
    title: 'Servo Motor Driver PCB (ELC-DRV-208)',
    category: 'Inward Inspection',
    subCategory: 'Electrical & Electronics components Inward',
    priority: 'High',
    status: 'To Do',
    assignedTo: inspectorDivya.name,
    assignedToEmail: inspectorDivya.email,
    assignedInspectors: [{ name: inspectorDivya.name, email: inspectorDivya.email }],
    assignedBy: adminEmail,
    assignedByName: adminName,
    createdBy: adminEmail,
    details: {
      partName: 'Servo Motor Driver PCB',
      vendorName: 'GDW Electronics',
      partNumber: 'ELC-DRV-208',
      grnNumber: 'GRN-2627-0102',
      receivedQty: '120',
      lotTotalQty: '200',
    },
    splitGroup: { batchId: 'TSK-2002', part: 1, total: 2, totalLotQty: 200 },
  });

  await Task.create({
    taskCode: 'TSK-2002-2',
    title: 'Servo Motor Driver PCB (ELC-DRV-208)',
    category: 'Inward Inspection',
    subCategory: 'Electrical & Electronics components Inward',
    priority: 'High',
    status: 'In Progress',
    assignedTo: inspectorKarthik.name,
    assignedToEmail: inspectorKarthik.email,
    assignedInspectors: [{ name: inspectorKarthik.name, email: inspectorKarthik.email }],
    assignedBy: adminEmail,
    assignedByName: adminName,
    createdBy: adminEmail,
    acceptedAt: hoursAgo(6),
    acceptedBy: inspectorKarthik.email,
    acceptedByName: inspectorKarthik.name,
    iirNumber: `IIR/${fy}/1`,
    details: {
      partName: 'Servo Motor Driver PCB',
      vendorName: 'GDW Electronics',
      partNumber: 'ELC-DRV-208',
      grnNumber: 'GRN-2627-0102',
      receivedQty: '80',
      lotTotalQty: '200',
    },
    splitGroup: { batchId: 'TSK-2002', part: 2, total: 2, totalLotQty: 200 },
    iirReport: {
      inspectionDate: todayStr,
      receivedQty: 80,
      sampledQty: 15,
      acceptedQty: 15,
      rejectedQty: 0,
      disposition: 'Accepted',
      checks: [
        {
          parameter: 'Visual & Solder Joint Check',
          testedQty: 15,
          passedQty: 15,
          rejectedQty: 0,
          result: 'Pass',
          observed: '15/15 pass (0 rej)',
        },
      ],
      remarks: 'Split batch 2/2 check points verified.',
      updatedAt: hoursAgo(5),
    },
  });

  // 3. Intermediate QC (Multiple Selected Inspectors, streamlined fields)
  const multiInspectors = [
    { name: inspectorKarthik.name, email: inspectorKarthik.email },
    { name: inspectorViswajit.name, email: inspectorViswajit.email },
    { name: inspectorTg.name, email: inspectorTg.email },
  ];
  await Task.create({
    taskCode: 'TSK-2003',
    title: 'QF-Sensor Pro v3 (Assembly Line)',
    category: 'Device Inspection',
    subCategory: 'Intermediate QC',
    priority: 'Critical',
    status: 'To Do',
    assignedTo: multiInspectors.map((i) => i.name).join(', '),
    assignedToEmail: multiInspectors[0].email,
    assignedInspectors: multiInspectors,
    assignedBy: managerEmail,
    assignedByName: managerName,
    createdBy: managerEmail,
    details: {
      deviceModel: 'QF-Sensor Pro v3',
      inspectionDescription: 'Assembly Line',
    },
  });

  // 4. In Progress Sub-Assembly QC with IIR Check Points draft
  await Task.create({
    taskCode: 'TSK-2004',
    title: 'Optical Sensor Core (QF-Flow X4)',
    category: 'Inward Inspection',
    subCategory: 'Sub - Assembly QC',
    priority: 'Medium',
    status: 'In Progress',
    assignedTo: inspectorKarthik.name,
    assignedToEmail: inspectorKarthik.email,
    assignedInspectors: [{ name: inspectorKarthik.name, email: inspectorKarthik.email }],
    assignedBy: adminEmail,
    assignedByName: adminName,
    createdBy: adminEmail,
    acceptedAt: hoursAgo(8),
    acceptedBy: inspectorKarthik.email,
    acceptedByName: inspectorKarthik.name,
    iirNumber: `IIR/${fy}/2`,
    details: {
      assemblyName: 'Optical Sensor Core',
      deviceName: 'QF-Flow X4',
      vendorName: 'Orion Electronics Ltd.',
      grnNumber: 'GRN-2627-0104',
      receivedQty: '40',
    },
    iirReport: {
      inspectionDate: todayStr,
      receivedQty: 40,
      sampledQty: 10,
      acceptedQty: 10,
      rejectedQty: 0,
      disposition: 'Accepted',
      checks: [
        {
          parameter: 'Harness Continuity & Alignment',
          testedQty: 10,
          passedQty: 10,
          rejectedQty: 0,
          result: 'Pass',
          observed: '10/10 pass (0 rej)',
        },
      ],
      remarks: 'Initial sub-assembly sample check complete.',
      updatedAt: hoursAgo(4),
    },
  });

  // 5. Submitted clean IIR awaiting Task / IIR / GRN Approval (Approvals Tabs 1, 2, 3)
  await Task.create({
    taskCode: 'TSK-2005',
    title: 'Medical Grade Silicone Gasket (CONS-GSK-902)',
    category: 'Inward Inspection',
    subCategory: 'Bought - out (Consumables)',
    priority: 'Medium',
    status: 'Review',
    assignedTo: inspectorDivya.name,
    assignedToEmail: inspectorDivya.email,
    assignedInspectors: [{ name: inspectorDivya.name, email: inspectorDivya.email }],
    assignedBy: adminEmail,
    assignedByName: adminName,
    createdBy: adminEmail,
    acceptedAt: hoursAgo(14),
    acceptedBy: inspectorDivya.email,
    acceptedByName: inspectorDivya.name,
    iirNumber: `IIR/${fy}/3`,
    details: {
      partName: 'Medical Grade Silicone Gasket',
      vendorName: 'PolySeal Polymers',
      partNumber: 'CONS-GSK-902',
      grnNumber: 'GRN-2627-0105',
      receivedQty: '150',
    },
    iirReport: {
      inspectionDate: todayStr,
      receivedQty: 150,
      sampledQty: 20,
      acceptedQty: 150,
      rejectedQty: 0,
      disposition: 'Accepted',
      grnClosed: false,
      reviewAssignedRole: 'QC Manager',
      submittedForReviewAt: hoursAgo(3),
      submittedForReviewBy: inspectorDivya.email,
      submittedForReviewByName: inspectorDivya.name,
      inspectorCompletedAt: hoursAgo(3),
      inspectorCompletedBy: inspectorDivya.email,
      inspectorCompletedByName: inspectorDivya.name,
      checks: [
        {
          parameter: 'Visual & Tear Defect Check',
          testedQty: 20,
          passedQty: 20,
          rejectedQty: 0,
          result: 'Pass',
          observed: '20/20 pass (0 rej)',
        },
        {
          parameter: 'Shore A Hardness Verification',
          testedQty: 20,
          passedQty: 20,
          rejectedQty: 0,
          result: 'Pass',
          observed: '20/20 pass (0 rej)',
        },
      ],
      remarks: 'All sampled gaskets within spec; submitted for IIR & GRN release.',
      updatedAt: hoursAgo(3),
    },
  });

  // 6. Open NCR awaiting QC Manager Review & CAPA (with Dimensional Observed Measurement)
  const task6 = await Task.create({
    taskCode: 'TSK-2006',
    title: 'Aluminum Sensor Housing (MCH-HSG-220)',
    category: 'Inward Inspection',
    subCategory: 'Mechanical components Inward',
    priority: 'Critical',
    status: 'Review',
    assignedTo: inspectorDivya.name,
    assignedToEmail: inspectorDivya.email,
    assignedInspectors: [{ name: inspectorDivya.name, email: inspectorDivya.email }],
    assignedBy: adminEmail,
    assignedByName: adminName,
    createdBy: adminEmail,
    acceptedAt: hoursAgo(18),
    acceptedBy: inspectorDivya.email,
    acceptedByName: inspectorDivya.name,
    iirNumber: `IIR/${fy}/4`,
    details: {
      partName: 'Aluminum Sensor Housing',
      vendorName: 'Apex Precision Metals',
      partNumber: 'MCH-HSG-220',
      grnNumber: 'GRN-2627-0108',
      receivedQty: '250',
    },
  });

  const rej6 = [
    {
      qty: 5,
      reason: 'Out of Dimensional Tolerance',
      observedMeasurement: '24.82 mm (Spec 25.00 ± 0.05)',
    },
    {
      qty: 5,
      reason: 'Surface Finish / Burrs / Scratches',
      observedMeasurement: '',
    },
  ];
  const ncr1 = await Ncr.create({
    ncrNumber: `NCR/${fy}/1`,
    taskId: task6._id,
    taskCode: task6.taskCode,
    iirNumber: task6.iirNumber,
    title: 'NCR — Aluminum Sensor Housing (MCH-HSG-220)',
    category: task6.category,
    subCategory: task6.subCategory,
    partName: 'Aluminum Sensor Housing',
    partNumber: 'MCH-HSG-220',
    vendorName: 'Apex Precision Metals',
    grnNumber: 'GRN-2627-0108',
    receivedQty: 250,
    sampledQty: 50,
    acceptedQty: 240,
    rejectedQty: 10,
    rejections: rej6,
    remarks: '5 housings undersized on bore ID and 5 had heavy machining burrs.',
    status: 'Review',
    assignedToRole: 'QC Manager',
    assignedToEmail: managerEmail,
    assignedToName: managerName,
    createdBy: inspectorDivya.email,
    createdByName: inspectorDivya.name,
  });
  task6.iirReport = {
    inspectionDate: todayStr,
    sampleCount: 3,
    receivedQty: 250,
    sampledQty: 50,
    acceptedQty: 240,
    rejectedQty: 10,
    disposition: 'Rejected / Hold',
    ncrNumber: ncr1.ncrNumber,
    ncrId: ncr1._id,
    grnClosed: false,
    reviewAssignedRole: 'QC Manager',
    submittedForReviewAt: hoursAgo(2),
    submittedForReviewBy: inspectorDivya.email,
    submittedForReviewByName: inspectorDivya.name,
    inspectorCompletedAt: hoursAgo(2),
    inspectorCompletedBy: inspectorDivya.email,
    inspectorCompletedByName: inspectorDivya.name,
    rejections: rej6,
    checks: [
      {
        parameter: 'Bore Inner Diameter',
        specification: '25.00',
        tolerancePlus: '+0.05',
        toleranceMinus: '-0.05',
        instrument: 'Digital Bore Gauge',
        uom: 'mm',
        sampleCount: 3,
        samples: ['24.99', '24.82', '25.01'],
        observed: '24.99, 24.82, 25.01',
        result: 'Fail',
      },
    ],
    remarks: ncr1.remarks,
    updatedAt: hoursAgo(2),
  };
  await task6.save();

  // 7. Registered DRN Pending GRN Approval (Approvals -> 5. DRN Approvals & 2. GRN Approvals)
  const task7 = await Task.create({
    taskCode: 'TSK-2007',
    title: '24V Switching Regulator Board (ELC-PWR-310)',
    category: 'Inward Inspection',
    subCategory: 'Electrical & Electronics components Inward',
    priority: 'High',
    status: 'Review',
    assignedTo: inspectorKarthik.name,
    assignedToEmail: inspectorKarthik.email,
    assignedInspectors: [{ name: inspectorKarthik.name, email: inspectorKarthik.email }],
    assignedBy: adminEmail,
    assignedByName: adminName,
    createdBy: adminEmail,
    acceptedAt: hoursAgo(26),
    acceptedBy: inspectorKarthik.email,
    acceptedByName: inspectorKarthik.name,
    iirNumber: `IIR/${fy}/5`,
    details: {
      partName: '24V Switching Regulator Board',
      vendorName: 'VoltLink Systems',
      partNumber: 'ELC-PWR-310',
      grnNumber: 'GRN-2627-0112',
      receivedQty: '100',
    },
  });

  const rej7 = [
    { qty: 12, reason: 'Electrical / Functional Failure', observedMeasurement: '' },
  ];
  const capa7 = [
    {
      rejectionReason: 'Electrical / Functional Failure',
      rootCause: 'Cold solder bridges under U3 buck regulator IC during vendor reflow.',
      correctiveAction: 'Quarantine 12 defective boards and issue vendor return DRN.',
      preventiveAction: 'Mandate 100% AOI check report per shipment lot from VoltLink.',
      addedBy: managerEmail,
      addedByName: managerName,
      addedAt: hoursAgo(1.5),
    },
  ];
  const ncr2 = await Ncr.create({
    ncrNumber: `NCR/${fy}/2`,
    drnNumber: `DRN/${fy}/1`,
    taskId: task7._id,
    taskCode: task7.taskCode,
    iirNumber: task7.iirNumber,
    title: 'NCR — 24V Switching Regulator Board (ELC-PWR-310)',
    category: task7.category,
    subCategory: task7.subCategory,
    partName: '24V Switching Regulator Board',
    partNumber: 'ELC-PWR-310',
    vendorName: 'VoltLink Systems',
    grnNumber: 'GRN-2627-0112',
    receivedQty: 100,
    sampledQty: 20,
    acceptedQty: 88,
    rejectedQty: 12,
    rejections: rej7,
    remarks: '12 boards failed 24V load regulation ripple limit.',
    status: 'DRN Issued',
    dispositionPath: 'DRN',
    grnClosed: false,
    managerDecision: `Registered DRN (DRN/${fy}/1) — Pending GRN Approval`,
    managerNotes: 'DRN registered for supplier replacement; ready for final GRN approval.',
    capa: capa7[0],
    capaActivities: capa7,
    reviewedAt: hoursAgo(1.5),
    reviewedBy: managerEmail,
    reviewedByName: managerName,
    assignedToRole: 'QC Manager',
    assignedToEmail: managerEmail,
    assignedToName: managerName,
    createdBy: inspectorKarthik.email,
    createdByName: inspectorKarthik.name,
  });
  task7.iirReport = {
    inspectionDate: todayStr,
    receivedQty: 100,
    sampledQty: 20,
    acceptedQty: 88,
    rejectedQty: 12,
    disposition: 'Rejected / Hold',
    ncrNumber: ncr2.ncrNumber,
    ncrId: ncr2._id,
    drnNumber: ncr2.drnNumber,
    grnClosed: false,
    reviewAssignedRole: 'QC Manager',
    submittedForReviewAt: hoursAgo(5),
    submittedForReviewBy: inspectorKarthik.email,
    submittedForReviewByName: inspectorKarthik.name,
    inspectorCompletedAt: hoursAgo(5),
    inspectorCompletedBy: inspectorKarthik.email,
    inspectorCompletedByName: inspectorKarthik.name,
    reviewedAt: hoursAgo(1.5),
    reviewedBy: managerEmail,
    reviewedByName: managerName,
    managerReviewNotes: ncr2.managerNotes,
    rejections: rej7,
    checks: [
      {
        parameter: '24V Load Output Stability',
        testedQty: 20,
        passedQty: 8,
        rejectedQty: 12,
        result: 'Fail',
        observed: '8/20 pass (12 rej)',
      },
    ],
    remarks: ncr2.remarks,
    updatedAt: hoursAgo(1.5),
  };
  await task7.save();

  // 8. NCR Moved to IIR Pending GRN Approval (Approvals -> 3. IIR Approvals & 2. GRN Approvals)
  const task8 = await Task.create({
    taskCode: 'TSK-2008',
    title: 'Display Driver Sub-Assembly (QF-Display S2)',
    category: 'Inward Inspection',
    subCategory: 'Sub - Assembly QC',
    priority: 'High',
    status: 'Review',
    assignedTo: inspectorDivya.name,
    assignedToEmail: inspectorDivya.email,
    assignedInspectors: [{ name: inspectorDivya.name, email: inspectorDivya.email }],
    assignedBy: adminEmail,
    assignedByName: adminName,
    createdBy: adminEmail,
    acceptedAt: hoursAgo(22),
    acceptedBy: inspectorDivya.email,
    acceptedByName: inspectorDivya.name,
    iirNumber: `IIR/${fy}/6`,
    details: {
      assemblyName: 'Display Driver Sub-Assembly',
      deviceName: 'QF-Display S2',
      vendorName: 'Lumina Optics',
      partNumber: 'SUB-DSP-405',
      grnNumber: 'GRN-2627-0115',
      receivedQty: '60',
    },
  });

  const rej8 = [
    { qty: 4, reason: 'Missing / Incorrect Part Marking', observedMeasurement: '' },
  ];
  const capa8 = [
    {
      rejectionReason: 'Missing / Incorrect Part Marking',
      rootCause: 'Laser batch date stamp misaligned on 4 display bezels.',
      correctiveAction: 'Re-labeled & verified barcode scan on all 4 sorted units.',
      preventiveAction: 'Added fixture guide pin before barcode print station.',
      addedBy: managerEmail,
      addedByName: managerName,
      addedAt: hoursAgo(1),
    },
  ];
  const ncr3 = await Ncr.create({
    ncrNumber: `NCR/${fy}/3`,
    taskId: task8._id,
    taskCode: task8.taskCode,
    iirNumber: task8.iirNumber,
    title: 'NCR — Display Driver Sub-Assembly (SUB-DSP-405)',
    category: task8.category,
    subCategory: task8.subCategory,
    partName: 'Display Driver Sub-Assembly',
    partNumber: 'SUB-DSP-405',
    vendorName: 'Lumina Optics',
    grnNumber: 'GRN-2627-0115',
    receivedQty: 60,
    sampledQty: 15,
    acceptedQty: 56,
    rejectedQty: 4,
    rejections: rej8,
    remarks: '4 units missing serial barcode sticker; reworked and re-verified.',
    status: 'Approved',
    dispositionPath: 'Approved',
    grnClosed: false,
    managerDecision: `Moved to IIR (IIR/${fy}/6) — Pending GRN Approval`,
    managerNotes: 'Lot cleared back to IIR (60 pcs accepted). Pending final GRN approval.',
    capa: capa8[0],
    capaActivities: capa8,
    reviewedAt: hoursAgo(1),
    reviewedBy: managerEmail,
    reviewedByName: managerName,
    assignedToRole: 'QC Manager',
    assignedToEmail: managerEmail,
    assignedToName: managerName,
    createdBy: inspectorDivya.email,
    createdByName: inspectorDivya.name,
  });
  task8.iirReport = {
    inspectionDate: todayStr,
    receivedQty: 60,
    sampledQty: 15,
    acceptedQty: 60,
    rejectedQty: 0,
    disposition: 'Accepted',
    ncrNumber: ncr3.ncrNumber,
    ncrId: ncr3._id,
    grnClosed: false,
    reviewAssignedRole: 'QC Manager',
    submittedForReviewAt: hoursAgo(4),
    submittedForReviewBy: inspectorDivya.email,
    submittedForReviewByName: inspectorDivya.name,
    inspectorCompletedAt: hoursAgo(4),
    inspectorCompletedBy: inspectorDivya.email,
    inspectorCompletedByName: inspectorDivya.name,
    reviewedAt: hoursAgo(1),
    reviewedBy: managerEmail,
    reviewedByName: managerName,
    managerReviewNotes: ncr3.managerNotes,
    rejections: rej8,
    checks: [
      {
        parameter: 'Display Backlight & Label Scan',
        testedQty: 15,
        passedQty: 15,
        rejectedQty: 0,
        result: 'Pass',
        observed: '15/15 pass (0 rej)',
      },
    ],
    remarks: ncr3.remarks,
    updatedAt: hoursAgo(1),
  };
  await task8.save();

  // 9. Completed Conditionally Approved Task + NCR (with Multiple CAPA rows + Qty added to same IIR)
  const task9 = await Task.create({
    taskCode: 'TSK-2009',
    title: 'QF-Monitor v2 (Intermediate QC)',
    category: 'Device Inspection',
    subCategory: 'Intermediate QC',
    priority: 'Medium',
    status: 'Complete',
    assignedTo: `${inspectorDivya.name}, ${inspectorKarthik.name}`,
    assignedToEmail: inspectorDivya.email,
    assignedInspectors: [
      { name: inspectorDivya.name, email: inspectorDivya.email },
      { name: inspectorKarthik.name, email: inspectorKarthik.email },
    ],
    assignedBy: managerEmail,
    assignedByName: managerName,
    createdBy: managerEmail,
    acceptedAt: hoursAgo(48),
    acceptedBy: inspectorKarthik.email,
    acceptedByName: inspectorKarthik.name,
    iirNumber: `FIR/${fy}/1`,
    details: {
      deviceModel: 'QF-Monitor v2',
      inspectionDescription: 'Intermediate QC',
    },
  });

  const rej9 = [
    {
      qty: 4,
      reason: 'Out of Dimensional Tolerance',
      observedMeasurement: '3.42 mm (Spec 3.50 ± 0.05)',
    },
    {
      qty: 2,
      reason: 'Surface Finish / Burrs / Scratches',
      observedMeasurement: '',
    },
  ];
  const capa9 = [
    {
      rejectionReason: 'Out of Dimensional Tolerance',
      rootCause: 'Bezel lip chamfer slightly undersized by 0.03 mm on cavity #2.',
      correctiveAction: 'Engineering confirmed functional sealing passes; release 4 pcs conditionally.',
      preventiveAction: 'Adjust CNC offset +0.04 mm on mold cavity #2.',
      addedBy: managerEmail,
      addedByName: managerName,
      addedAt: hoursAgo(12),
    },
    {
      rejectionReason: 'Surface Finish / Burrs / Scratches',
      rootCause: 'Tray divider rub marks during internal line transfer.',
      correctiveAction: 'Buffed minor scuff marks on 2 units; conditionally approved into IIR.',
      preventiveAction: 'Switch to foam-lined WIP trays on intermediate station.',
      addedBy: managerEmail,
      addedByName: managerName,
      addedAt: hoursAgo(12),
    },
  ];
  const ncr4 = await Ncr.create({
    ncrNumber: `NCR/${fy}/4`,
    taskId: task9._id,
    taskCode: task9.taskCode,
    iirNumber: task9.iirNumber,
    title: 'NCR — QF-Monitor v2 (Intermediate QC)',
    category: task9.category,
    subCategory: task9.subCategory,
    partName: 'QF-Monitor v2',
    partNumber: 'MON-V2-INT',
    vendorName: 'Internal Assembly Line',
    grnNumber: 'INT-2627-0019',
    receivedQty: 80,
    sampledQty: 16,
    acceptedQty: 80,
    rejectedQty: 0,
    conditionallyApprovedQty: 6,
    rejections: rej9,
    remarks: '6 units flagged during mid-line QC; cleared conditionally into same IIR.',
    status: 'Conditionally Approved',
    dispositionPath: 'Conditionally Approved',
    grnClosed: true,
    grnClosedAt: hoursAgo(12),
    managerDecision: `Conditionally Approved (+6 pcs added to FIR/${fy}/1) & GRN Closed`,
    managerNotes: 'Verified sealing fit; conditionally approved all 6 pcs back into same IIR.',
    capa: {
      rootCause: capa9.map((c) => c.rootCause).join(' | '),
      correctiveAction: capa9.map((c) => c.correctiveAction).join(' | '),
      preventiveAction: capa9.map((c) => c.preventiveAction).join(' | '),
      addedBy: managerEmail,
      addedByName: managerName,
      addedAt: hoursAgo(12),
    },
    capaActivities: capa9,
    reviewedAt: hoursAgo(12),
    reviewedBy: managerEmail,
    reviewedByName: managerName,
    assignedToRole: 'QC Manager',
    assignedToEmail: managerEmail,
    assignedToName: managerName,
    createdBy: inspectorKarthik.email,
    createdByName: inspectorKarthik.name,
  });
  task9.iirReport = {
    inspectionDate: todayStr,
    sampleCount: 3,
    receivedQty: 80,
    sampledQty: 16,
    acceptedQty: 80,
    rejectedQty: 0,
    conditionallyApprovedQty: 6,
    disposition: 'Conditionally Approved',
    ncrNumber: ncr4.ncrNumber,
    ncrId: ncr4._id,
    grnClosed: true,
    grnClosedAt: hoursAgo(12),
    submittedForReviewAt: hoursAgo(20),
    submittedForReviewBy: inspectorKarthik.email,
    submittedForReviewByName: inspectorKarthik.name,
    inspectorCompletedAt: hoursAgo(20),
    inspectorCompletedBy: inspectorKarthik.email,
    inspectorCompletedByName: inspectorKarthik.name,
    reviewedAt: hoursAgo(12),
    reviewedBy: managerEmail,
    reviewedByName: managerName,
    managerReviewNotes: ncr4.managerNotes,
    completedAt: hoursAgo(12),
    completedBy: managerEmail,
    completedByName: managerName,
    rejections: rej9,
    checks: [
      {
        parameter: 'Chassis Gap & Seal Lip',
        specification: '3.50',
        tolerancePlus: '+0.05',
        toleranceMinus: '-0.05',
        instrument: 'Vernier Caliper',
        uom: 'mm',
        sampleCount: 3,
        samples: ['3.48', '3.42', '3.51'],
        observed: '3.48, 3.42, 3.51',
        result: 'Fail',
      },
    ],
    remarks: ncr4.remarks,
    updatedAt: hoursAgo(12),
  };
  await task9.save();

  // 10. Completed Clean Vendor-line Inspection (Full Approved & GRN Closed)
  await Task.create({
    taskCode: 'TSK-2010',
    title: 'SMT Line Pre-Dispatch Audit — Orion Line B',
    category: 'Vendor-line Inspection',
    subCategory: 'Vendor Visit Inspection',
    priority: 'Low',
    status: 'Complete',
    assignedTo: managerName,
    assignedToEmail: managerEmail,
    assignedInspectors: [{ name: managerName, email: managerEmail }],
    assignedBy: adminEmail,
    assignedByName: adminName,
    createdBy: adminEmail,
    acceptedAt: hoursAgo(72),
    acceptedBy: managerEmail,
    acceptedByName: managerName,
    iirNumber: `VIR/${fy}/1`,
    details: {
      vendorName: 'Orion Electronics Ltd.',
      productionLine: 'Line B · Chennai',
      batchOrWorkOrder: 'WO-9952',
      auditType: 'Pre-Dispatch Lot Check',
      lineContact: 'R. Karthik',
    },
    iirReport: {
      inspectionDate: todayStr,
      sampleCount: 2,
      receivedQty: 50,
      sampledQty: 10,
      acceptedQty: 50,
      rejectedQty: 0,
      disposition: 'Accepted',
      grnClosed: true,
      grnClosedAt: hoursAgo(36),
      submittedForReviewAt: hoursAgo(40),
      submittedForReviewBy: managerEmail,
      submittedForReviewByName: managerName,
      inspectorCompletedAt: hoursAgo(40),
      inspectorCompletedBy: managerEmail,
      inspectorCompletedByName: managerName,
      reviewedAt: hoursAgo(36),
      reviewedBy: managerEmail,
      reviewedByName: managerName,
      managerReviewNotes: 'All SMT reflow parameters verified and GRN closed.',
      completedAt: hoursAgo(36),
      completedBy: managerEmail,
      completedByName: managerName,
      checks: [
        {
          parameter: 'Reflow Peak Temp',
          specification: '245',
          tolerancePlus: '+5',
          toleranceMinus: '-5',
          instrument: 'Thermal Profiler',
          uom: '°C',
          sampleCount: 2,
          samples: ['244', '246'],
          observed: '244, 246',
          result: 'Pass',
        },
      ],
      remarks: 'Zero line defects observed.',
      updatedAt: hoursAgo(36),
    },
  });

  // 11. Completed & Closed DRN Record (for DRN Register, Approved/Closed Tabs & Traceability)
  const task11 = await Task.create({
    taskCode: 'TSK-2011',
    title: 'Stainless Steel Flange Plate (MCH-FLG-118)',
    category: 'Inward Inspection',
    subCategory: 'Mechanical components Inward',
    priority: 'High',
    status: 'Complete',
    assignedTo: inspectorDivya.name,
    assignedToEmail: inspectorDivya.email,
    assignedInspectors: [{ name: inspectorDivya.name, email: inspectorDivya.email }],
    assignedBy: adminEmail,
    assignedByName: adminName,
    createdBy: adminEmail,
    acceptedAt: hoursAgo(96),
    acceptedBy: inspectorDivya.email,
    acceptedByName: inspectorDivya.name,
    iirNumber: `IIR/${fy}/7`,
    details: {
      partName: 'Stainless Steel Flange Plate',
      vendorName: 'Apex Precision Metals',
      partNumber: 'MCH-FLG-118',
      grnNumber: 'GRN-2627-0088',
      receivedQty: '120',
    },
  });

  const rej11 = [
    {
      qty: 18,
      reason: 'Out of Dimensional Tolerance',
      observedMeasurement: '10.28 mm hole pitch (Spec 10.00 ± 0.10)',
    },
  ];
  const capa11 = [
    {
      rejectionReason: 'Out of Dimensional Tolerance',
      rootCause: 'Drill jig bushing worn out on supplier station 3.',
      correctiveAction: 'Issued DRN for 18 rejected plates; vendor replaced bushing.',
      preventiveAction: 'Added go/no-go pin gauge audit every 100 parts.',
      addedBy: managerEmail,
      addedByName: managerName,
      addedAt: hoursAgo(60),
    },
  ];
  const ncr5 = await Ncr.create({
    ncrNumber: `NCR/${fy}/5`,
    drnNumber: `DRN/${fy}/2`,
    taskId: task11._id,
    taskCode: task11.taskCode,
    iirNumber: task11.iirNumber,
    title: 'NCR — Stainless Steel Flange Plate (MCH-FLG-118)',
    category: task11.category,
    subCategory: task11.subCategory,
    partName: 'Stainless Steel Flange Plate',
    partNumber: 'MCH-FLG-118',
    vendorName: 'Apex Precision Metals',
    grnNumber: 'GRN-2627-0088',
    receivedQty: 120,
    sampledQty: 25,
    acceptedQty: 102,
    rejectedQty: 18,
    rejections: rej11,
    remarks: '18 flanges out of pitch tolerance; rejected via DRN.',
    status: 'DRN Issued',
    dispositionPath: 'DRN',
    grnClosed: true,
    grnClosedAt: hoursAgo(60),
    managerDecision: `Registered DRN (DRN/${fy}/2) & GRN Closed`,
    managerNotes: 'Approved DRN scrap/return and closed GRN.',
    capa: capa11[0],
    capaActivities: capa11,
    reviewedAt: hoursAgo(60),
    reviewedBy: managerEmail,
    reviewedByName: managerName,
    assignedToRole: 'QC Manager',
    assignedToEmail: managerEmail,
    assignedToName: managerName,
    createdBy: inspectorDivya.email,
    createdByName: inspectorDivya.name,
  });
  task11.iirReport = {
    inspectionDate: todayStr,
    sampleCount: 2,
    receivedQty: 120,
    sampledQty: 25,
    acceptedQty: 102,
    rejectedQty: 18,
    disposition: 'Rejected / Hold',
    ncrNumber: ncr5.ncrNumber,
    ncrId: ncr5._id,
    drnNumber: ncr5.drnNumber,
    grnClosed: true,
    grnClosedAt: hoursAgo(60),
    submittedForReviewAt: hoursAgo(70),
    submittedForReviewBy: inspectorDivya.email,
    submittedForReviewByName: inspectorDivya.name,
    inspectorCompletedAt: hoursAgo(70),
    inspectorCompletedBy: inspectorDivya.email,
    inspectorCompletedByName: inspectorDivya.name,
    reviewedAt: hoursAgo(60),
    reviewedBy: managerEmail,
    reviewedByName: managerName,
    managerReviewNotes: ncr5.managerNotes,
    completedAt: hoursAgo(60),
    completedBy: managerEmail,
    completedByName: managerName,
    rejections: rej11,
    checks: [
      {
        parameter: 'Flange Bolt Pitch',
        specification: '10.00',
        tolerancePlus: '+0.10',
        toleranceMinus: '-0.10',
        instrument: 'CMM / Vernier',
        uom: 'mm',
        sampleCount: 2,
        samples: ['10.02', '10.28'],
        observed: '10.02, 10.28',
        result: 'Fail',
      },
    ],
    remarks: ncr5.remarks,
    updatedAt: hoursAgo(60),
  };
  await task11.save();

  // 12. Engineer-Completed NCR Pending QC Manager Approval (4. NCR Approvals -> Pending Approval)
  const task12 = await Task.create({
    taskCode: 'TSK-2012',
    title: 'Copper Busbar Terminal Block (ELC-BUS-310)',
    category: 'Inward Inspection',
    subCategory: 'Electrical & Electronics components Inward',
    priority: 'High',
    status: 'Review',
    assignedTo: inspectorDivya.name,
    assignedToEmail: inspectorDivya.email,
    assignedInspectors: [{ name: inspectorDivya.name, email: inspectorDivya.email }],
    assignedBy: adminEmail,
    assignedByName: adminName,
    createdBy: adminEmail,
    acceptedAt: hoursAgo(22),
    acceptedBy: inspectorDivya.email,
    acceptedByName: inspectorDivya.name,
    iirNumber: `IIR/${fy}/8`,
    details: {
      partName: 'Copper Busbar Terminal Block',
      vendorName: 'Voltcraft Connectors Pvt Ltd',
      partNumber: 'ELC-BUS-310',
      grnNumber: 'GRN-2627-0155',
      receivedQty: '150',
    },
  });

  const rej12 = [
    {
      qty: 12,
      reason: 'Missing / Incorrect Marking or Label',
      observedMeasurement: '',
    },
  ];
  const capa12 = [
    {
      rejectionReason: 'Missing / Incorrect Marking or Label',
      rootCause: 'Laser marking stencil misaligned at supplier secondary station.',
      correctiveAction: '100% sorted 150 pcs; 12 terminals re-marked & continuity tested OK.',
      preventiveAction: 'Vendor updated fixture stop and added first-off laser check.',
      addedBy: engineerArun.email,
      addedByName: engineerArun.name,
      addedAt: hoursAgo(3),
    },
  ];
  const ncr6 = await Ncr.create({
    ncrNumber: `NCR/${fy}/6`,
    taskId: task12._id,
    taskCode: task12.taskCode,
    iirNumber: task12.iirNumber,
    title: 'NCR — Copper Busbar Terminal Block (ELC-BUS-310)',
    category: task12.category,
    subCategory: task12.subCategory,
    partName: 'Copper Busbar Terminal Block',
    partNumber: 'ELC-BUS-310',
    vendorName: 'Voltcraft Connectors Pvt Ltd',
    grnNumber: 'GRN-2627-0155',
    receivedQty: 150,
    sampledQty: 25,
    acceptedQty: 138,
    rejectedQty: 12,
    rejections: rej12,
    remarks: '12 terminals missing polarity laser print; sorted & verified by QC Engineer.',
    status: 'Pending Approval',
    dispositionPath: '',
    proposedDisposition: 'Move to IIR',
    proposedConditionalQty: 0,
    engineerNotes: 'CAPA verified on shop floor; recommend Move to IIR for final GRN release.',
    submittedForApprovalAt: hoursAgo(3),
    submittedForApprovalBy: engineerArun.email,
    submittedForApprovalByName: engineerArun.name,
    grnClosed: false,
    managerDecision: 'Engineer Completed (Move to IIR) — Pending QC Manager Approval',
    managerNotes: 'CAPA verified on shop floor; recommend Move to IIR for final GRN release.',
    capa: capa12[0],
    capaActivities: capa12,
    assignedToRole: 'QC Manager',
    assignedToEmail: managerEmail,
    assignedToName: managerName,
    createdBy: inspectorDivya.email,
    createdByName: inspectorDivya.name,
  });
  task12.iirReport = {
    inspectionDate: todayStr,
    sampleCount: 2,
    receivedQty: 150,
    sampledQty: 25,
    acceptedQty: 138,
    rejectedQty: 12,
    disposition: 'Rejected / Hold',
    ncrNumber: ncr6.ncrNumber,
    ncrId: ncr6._id,
    grnClosed: false,
    submittedForReviewAt: hoursAgo(10),
    submittedForReviewBy: inspectorDivya.email,
    submittedForReviewByName: inspectorDivya.name,
    inspectorCompletedAt: hoursAgo(10),
    inspectorCompletedBy: inspectorDivya.email,
    inspectorCompletedByName: inspectorDivya.name,
    rejections: rej12,
    checks: [
      {
        parameter: 'Terminal Pitch',
        specification: '12.50',
        tolerancePlus: '+0.15',
        toleranceMinus: '-0.15',
        instrument: 'Digital Vernier',
        uom: 'mm',
        sampleCount: 2,
        samples: ['12.48', '12.52'],
        observed: '12.48, 12.52',
        result: 'Pass',
      },
      {
        parameter: 'Dielectric Insulation (2kV)',
        specification: 'Pass',
        tolerancePlus: '0',
        toleranceMinus: '0',
        instrument: 'Hipot Tester',
        uom: 'kV',
        sampleCount: 2,
        samples: ['Pass', 'Pass'],
        observed: 'Pass, Pass',
        result: 'Pass',
      },
    ],
    remarks: ncr6.remarks,
    updatedAt: hoursAgo(3),
  };
  await task12.save();

  // 13. QC Engineer-created task requiring Task Approval (Approvals -> 1. Task)
  await Task.create({
    taskCode: 'TSK-2013',
    title: 'Anodized Heat Sink Housing (MCH-HSK-412)',
    category: 'Inward Inspection',
    subCategory: 'Mechanical components Inward',
    priority: 'High',
    status: 'To Do',
    assignedTo: inspectorDivya.name,
    assignedToEmail: inspectorDivya.email,
    assignedInspectors: [{ name: inspectorDivya.name, email: inspectorDivya.email }],
    assignedBy: engineerArun.email,
    assignedByName: engineerArun.name,
    createdBy: engineerArun.email,
    createdByRole: 'QC Engineer',
    requiresTaskApproval: true,
    description: 'Engineer-initiated inward dimensional verification before production release.',
    details: {
      partName: 'Anodized Heat Sink Housing',
      vendorName: 'Apex Precision Metals',
      partNumber: 'MCH-HSK-412',
      grnNumber: 'GRN-2627-0162',
      receivedQty: '60',
    },
  });

  // 14. Self-assigned Own Task created by Admin/Manager requiring Task Approval (Approvals -> 1. Task)
  await Task.create({
    taskCode: 'TSK-2014',
    title: 'Calibration Fixture Audit (QF-Rig-04)',
    category: 'Device Inspection',
    subCategory: 'Intermediate QC',
    priority: 'Medium',
    status: 'To Do',
    assignedTo: adminName,
    assignedToEmail: adminEmail,
    assignedInspectors: [{ name: adminName, email: adminEmail }],
    assignedBy: adminEmail,
    assignedByName: adminName,
    createdBy: adminEmail,
    createdByRole: 'Administration',
    requiresTaskApproval: true,
    description: 'Self-assigned intermediate QC rig calibration verification.',
    details: {
      deviceModel: 'QF-Rig-04',
      inspectionDescription: 'Intermediate QC',
    },
  });

  // Set sequence counters cleanly so subsequent auto-numbering continues smoothly
  await IirCounter.findOneAndUpdate({ _id: `IIR/${fy}` }, { $set: { seq: 8 } }, { upsert: true });
  await IirCounter.findOneAndUpdate({ _id: `FIR/${fy}` }, { $set: { seq: 1 } }, { upsert: true });
  await IirCounter.findOneAndUpdate({ _id: `VIR/${fy}` }, { $set: { seq: 1 } }, { upsert: true });
  await NcrCounter.findOneAndUpdate({ _id: `NCR/${fy}` }, { $set: { seq: 6 } }, { upsert: true });
  await DrnCounter.findOneAndUpdate({ _id: `DRN/${fy}` }, { $set: { seq: 2 } }, { upsert: true });

  const totalTasks = await Task.countDocuments();
  const totalNcrs = await Ncr.countDocuments();
  console.log(
    `[ikin Seed] Cleared legacy tasks/NCRs and seeded ${totalTasks} tasks across all categories & approval states, and ${totalNcrs} NCR/DRN records (FY ${fy}).`
  );
  await mongoose.disconnect();
}

seed().catch((error) => {
  console.error('[ikin Seed] Failed:', error);
  process.exit(1);
});

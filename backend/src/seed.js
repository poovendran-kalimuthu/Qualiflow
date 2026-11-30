import './config/env.js';
import mongoose from 'mongoose';
import { connectDB } from './config/db.js';
import { User } from './models/User.js';
import { Task } from './models/Task.js';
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

const sampleTasks = [
  {
    taskCode: 'TSK-1001',
    title: 'PCB Aluminum Enclosure (MECH-ENC-412)',
    category: 'Inward Inspection',
    subCategory: 'Mechanical components Inward',
    priority: 'High',
    status: 'To Do',
    assignedTo: 'Divya Sharma',
    description: 'Perform AQL 1.5 dimensional inspection on incoming housing lot.',
    details: {
      partName: 'PCB Aluminum Enclosure',
      vendorName: 'Apex Precision Metals',
      partNumber: 'MECH-ENC-412',
      grnNumber: 'GRN-2026-412',
      receivedQty: '50',
    },
  },
  {
    taskCode: 'TSK-1002',
    title: 'QF-Sensor Pro v3 Final Calibration',
    category: 'Device Inspection',
    subCategory: 'Final QC',
    priority: 'Critical',
    status: 'To Do',
    assignedTo: 'Karthik Raja',
    dueDate: new Date('2026-12-01'),
    description: 'Run pressure & thermal drift test across 12 sensor units.',
    details: {
      deviceModel: 'QF-Sensor Pro v3',
      serialNumber: 'SN-00492',
      firmwareVersion: 'v2.4.1',
      testRigId: 'RIG-07',
      inspectionStage: 'Final Functional QC',
    },
  },
  {
    taskCode: 'TSK-1003',
    title: 'Solder Reflow Profile Verification',
    category: 'Vendor-line Inspection',
    subCategory: 'Vendor Visit Inspection',
    priority: 'High',
    status: 'In Progress',
    assignedTo: 'Marcus Chen',
    dueDate: new Date('2026-12-02'),
    description: 'Audit peak thermal zones on vendor SMT Line B before batch run.',
    details: {
      vendorName: 'Orion Electronics Ltd.',
      productionLine: 'Line B · Chennai',
      batchOrWorkOrder: 'WO-9910',
      auditType: 'In-Line Process Audit',
      lineContact: 'R. Karthik',
    },
  },
  {
    taskCode: 'TSK-1004',
    title: 'Medical Grade Silicone Gasket (CONS-GSK-902)',
    category: 'Inward Inspection',
    subCategory: 'Bought - out (Consumables)',
    priority: 'Medium',
    status: 'In Progress',
    assignedTo: 'Divya Sharma',
    description: 'Verify Shore A hardness and incoming batch traceability.',
    details: {
      partName: 'Medical Grade Silicone Gasket',
      vendorName: 'PolySeal Polymers',
      partNumber: 'CONS-GSK-902',
      grnNumber: 'GRN-2026-419',
      receivedQty: '32',
    },
  },
  {
    taskCode: 'TSK-1005',
    title: 'Controller Board Burn-In Sign-off',
    category: 'Device Inspection',
    subCategory: 'Intermediate QC',
    priority: 'Medium',
    status: 'Review',
    assignedTo: 'Arun Kumar',
    dueDate: new Date('2026-12-04'),
    description: 'Review 24-hour burn-in telemetry logs and fault thresholds.',
    details: {
      deviceModel: 'QF-Controller X2',
      serialNumber: 'SN-00518',
      firmwareVersion: 'v3.0.2',
      testRigId: 'RIG-03',
      inspectionStage: 'Burn-In Test',
    },
  },
  {
    taskCode: 'TSK-1006',
    title: 'Harness Crimping CAPA Effectiveness Audit',
    category: 'Vendor-line Inspection',
    subCategory: 'CAPA Visit',
    priority: 'High',
    status: 'Review',
    assignedTo: 'Priya Nair',
    dueDate: new Date('2026-12-05'),
    description: 'Inspect pull-force CAPA corrective actions at vendor facility.',
    details: {
      vendorName: 'VoltLink Systems',
      productionLine: 'Line A · Bengaluru',
      batchOrWorkOrder: 'WO-9944',
      auditType: 'Pre-Dispatch Lot Check',
      lineContact: 'S. Meena',
    },
  },
  {
    taskCode: 'TSK-1007',
    title: '24V Power Supply PCB (ELEC-PSU-851)',
    category: 'Inward Inspection',
    subCategory: 'Electrical & Electronics components Inward',
    priority: 'Low',
    status: 'Complete',
    assignedTo: 'Divya Sharma',
    description: 'Completed dielectric breakdown check and continuity test.',
    details: {
      partName: '24V Power Supply PCB',
      vendorName: 'Lumina Optics',
      partNumber: 'ELEC-PSU-851',
      grnNumber: 'GRN-2026-398',
      receivedQty: '20',
    },
  },
  {
    taskCode: 'TSK-1008',
    title: 'Display Bezel Final Cosmetic Inspection',
    category: 'Device Inspection',
    subCategory: 'Final Visual Inspection',
    priority: 'Medium',
    status: 'Complete',
    assignedTo: 'Arun Kumar',
    dueDate: new Date('2026-11-26'),
    description: 'Verified label legibility, bezel finish, and packaging seal.',
    details: {
      deviceModel: 'QF-Monitor v2',
      serialNumber: 'SN-00440',
      firmwareVersion: 'v2.1.0',
      testRigId: 'RIG-02',
      inspectionStage: 'In-Process Assembly',
    },
  },
];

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

  for (const sampleTask of sampleTasks) {
    const matchedUser = sampleUsers.find((u) => u.name === sampleTask.assignedTo);
    const assignedToEmail = matchedUser ? matchedUser.email : '';

    await Task.findOneAndUpdate(
      { taskCode: sampleTask.taskCode },
      {
        $setOnInsert: {
          ...sampleTask,
          assignedToEmail,
          assignedBy: PRIMARY_ADMIN_EMAIL,
          assignedByName: 'Poovendran Hari',
          createdBy: PRIMARY_ADMIN_EMAIL,
        },
      },
      { upsert: true, new: true }
    );
    await Task.updateOne(
      { taskCode: sampleTask.taskCode, $or: [{ subCategory: '' }, { subCategory: { $exists: false } }] },
      { $set: { subCategory: sampleTask.subCategory } }
    );
    if (assignedToEmail) {
      await Task.updateOne(
        {
          taskCode: sampleTask.taskCode,
          $or: [{ assignedToEmail: '' }, { assignedToEmail: { $exists: false } }],
        },
        {
          $set: {
            assignedToEmail,
            assignedBy: PRIMARY_ADMIN_EMAIL,
            assignedByName: 'Poovendran Hari',
          },
        }
      );
    }
  }

  console.log('[Qualiflow Seed] Seeded Administration, dummy QC users (default password: Qualiflow123!), and sample Kanban tasks.');
  await mongoose.disconnect();
}

seed().catch((error) => {
  console.error('[Qualiflow Seed] Failed:', error);
  process.exit(1);
});

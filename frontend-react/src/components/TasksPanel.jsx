import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircuitBoard,
  ClipboardCheck,
  Clock,
  Cog,
  Columns3,
  Cpu,
  Eye,
  Factory,
  FileCheck2,
  FileDown,
  Flag,
  FolderTree,
  Layers,
  LayoutGrid,
  List,
  Lock,
  MoreHorizontal,
  Package,
  PackageCheck,
  Pencil,
  Plus,
  PlusCircle,
  RotateCcw,
  Search,
  ShieldAlert,
  SlidersHorizontal,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import Modal from './Modal.jsx';
import CustomSelect, { handleFormEnterAdvance } from './CustomSelect.jsx';
import { SyncStatusBadge, TasksSkeletonGrid } from './SkeletonLoaders.jsx';
import { TaskTimelineModal } from './TaskTimelineOverview.jsx';
import { qmsApi } from '../api/client.js';
import { confirmAction } from '../utils/confirmBus.js';
import { buildDraftKey, clearDraft, readDraft, writeDraft } from '../utils/draftStorage.js';
import { reportAlert } from '../utils/toastBus.js';
import { downloadIirPdfReport } from '../utils/iirPdfReport.js';
import { getTaskOverview } from '../utils/taskTimeline.js';
import { isValidGrnNumber, normalizeGrnNumber } from '../utils/releaseLabelHelpers.js';
import { useSlidingTabIndicator } from '../utils/animations.js';
import { SlidingTabList } from './ui/SlidingTabList.jsx';
import {
  canAssignerDeleteTask,
  canUserWorkOnTask,
  getAssignedInspectorsList,
  getTaskAssigneesLabel,
  isTaskAccepted,
  isTaskAssigned,
  isTaskAssignee,
  isTaskAssigner,
} from '../utils/taskAccess.js';

const CATEGORY_ICON_MAP = {
  'Inward Inspection': PackageCheck,
  'Device Inspection': Cpu,
  'Vendor-line Inspection': Factory,
};

const SUBCATEGORY_META = {
  'Mechanical components Inward': {
    icon: Cog,
    hint: 'Machined housings, enclosures, fasteners & dimensional tolerances',
  },
  'Electrical & Electronics components Inward': {
    icon: CircuitBoard,
    hint: 'PCBs, power modules, cables, sensors & ESD verification',
  },
  'Bought - out (Consumables)': {
    icon: Package,
    hint: 'Gaskets, adhesives, labels, packaging & standard COTS stock',
  },
  'Sub - Assembly QC': {
    icon: Layers,
    hint: 'Pre-assembled modules, sub-frames & kitted vendor builds',
  },
  'Intermediate QC': {
    icon: SlidersHorizontal,
    hint: 'In-process assembly verification, torque & mid-line build checks',
  },
  'Final QC': {
    icon: CheckCircle2,
    hint: 'End-of-line calibration, functional testing, firmware & burn-in',
  },
  'Final Visual Inspection': {
    icon: Eye,
    hint: 'Cosmetic finish, labeling, serialization & dispatch readiness',
  },
  'Vendor Visit Inspection': {
    icon: ClipboardCheck,
    hint: 'On-site supplier production line audit, FAI & lot checks',
  },
  'CAPA Visit': {
    icon: ShieldAlert,
    hint: 'Corrective & preventive action effectiveness audit at vendor site',
  },
};

const PRIORITIES = ['Low', 'Medium', 'High', 'Critical'];

export const TASK_CATEGORIES = [
  {
    id: 'Inward Inspection',
    label: 'Inward Inspection',
    num: '01',
    subtitle: 'Incoming raw material, lot sampling & CoA checks',
    pathLabel: 'Inward Inspection Path',
    tone: 'cyan',
    subCategories: [
      'Mechanical components Inward',
      'Electrical & Electronics components Inward',
      'Bought - out (Consumables)',
      'Sub - Assembly QC',
    ],
    fields: [
      { key: 'supplierName', label: 'Supplier / Vendor Name', type: 'text', placeholder: 'e.g. Apex Precision Metals', required: true },
      { key: 'poOrGrnNumber', label: 'PO / GRN Number', type: 'text', placeholder: 'e.g. GRN-2026-412', required: true },
      { key: 'lotNumber', label: 'Material / Lot Number', type: 'text', placeholder: 'e.g. LOT-884', required: true },
      { key: 'sampleQty', label: 'Sample Quantity', type: 'number', placeholder: 'e.g. 50', required: false },
      {
        key: 'coaStatus',
        label: 'CoA Status',
        type: 'select',
        options: ['Pending', 'Verified', 'Missing'],
        defaultValue: 'Pending',
        required: false,
      },
    ],
  },
  {
    id: 'Device Inspection',
    label: 'Device Inspection',
    num: '02',
    subtitle: 'Device assembly verification, functional & safety QC',
    pathLabel: 'Device Inspection Path',
    tone: 'indigo',
    subCategories: [
      'Intermediate QC',
      'Final QC',
      'Final Visual Inspection',
    ],
    fields: [
      { key: 'deviceModel', label: 'Device Model', type: 'text', placeholder: 'e.g. QF-Sensor Pro v3', required: true },
      { key: 'serialNumber', label: 'Serial / Unit Number', type: 'text', placeholder: 'e.g. SN-00492', required: true },
      { key: 'firmwareVersion', label: 'Firmware / Build Version', type: 'text', placeholder: 'e.g. v2.4.1', required: false },
      { key: 'testRigId', label: 'Test Rig / Calibration ID', type: 'text', placeholder: 'e.g. RIG-07', required: true },
      { key: 'productionOrderNumber', label: 'Production Order No', type: 'text', placeholder: 'e.g. PO-2026-308 (optional)', required: false },
      {
        key: 'inspectionStage',
        label: 'Device Stage',
        type: 'select',
        options: ['In-Process Assembly', 'Final Functional QC', 'Burn-In Test'],
        defaultValue: 'Final Functional QC',
        required: false,
      },
    ],
  },
  {
    id: 'Vendor-line Inspection',
    label: 'Vendor - line QC',
    num: '03',
    subtitle: 'Supplier production line & pre-dispatch inspection',
    pathLabel: 'Vendor - line QC Path',
    tone: 'amber',
    showTaskCode: false,
    showDueDate: false,
    titleOptions: [
      'Development Sample Inspection',
      'First Article Inspection',
      'In-Process QC',
      'Finished Goods QC',
    ],
    subCategories: [],
    fields: [
      { key: 'vendorName', label: 'Vendor Name', type: 'text', placeholder: 'e.g. Orion Electronics Ltd.', required: true },
      { key: 'lineContact', label: 'Vendor Line Contact', type: 'text', placeholder: 'e.g. R. Karthik', required: false },
    ],
  },
];

function getCategoryDisplayLabel(categoryId) {
  const match = TASK_CATEGORIES.find((c) => c.id === categoryId);
  return match ? match.label : categoryId;
}

function getCategoryTone(categoryId) {
  const match = TASK_CATEGORIES.find((c) => c.id === categoryId);
  return match ? match.tone : 'cyan';
}

function getDefaultSubCategory(categoryId) {
  const match = TASK_CATEGORIES.find((c) => c.id === categoryId) || TASK_CATEGORIES[0];
  return match.subCategories[0] || '';
}

const KANBAN_COLUMNS = [
  { id: 'To Do', label: 'To Do', dotClass: 'kb-dot-todo', countClass: 'kb-count-todo', progress: 0 },
  { id: 'In Progress', label: 'In Progress', dotClass: 'kb-dot-progress', countClass: 'kb-count-progress', progress: 2 },
  { id: 'Review', label: 'Review', dotClass: 'kb-dot-review', countClass: 'kb-count-review', progress: 3 },
  { id: 'Complete', label: 'Complete', dotClass: 'kb-dot-complete', countClass: 'kb-count-complete', progress: 4 },
];

const TASK_STAGES = KANBAN_COLUMNS.map((c) => c.id);

const CATEGORY_PILL_CLASS = {
  'Inward Inspection': 'tm-cat-inward',
  'Device Inspection': 'tm-cat-device',
  'Vendor-line Inspection': 'tm-cat-vendor',
};

const PRIORITY_TAG_CLASS = {
  Low: 'kb-tag-low',
  Medium: 'kb-tag-medium',
  High: 'kb-tag-high',
  Critical: 'kb-tag-critical',
};

function TaskLogoMark() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#ffffff" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M9 11l3 3L22 4" />
      <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />
    </svg>
  );
}

const INWARD_COMPONENT_FORM_CONFIG = {
  showTitle: false,
  showDueDate: false,
  showTaskCode: false,
  fields: [
    {
      key: 'partName',
      label: 'Part Name',
      type: 'text',
      placeholder: 'e.g. Sensor Housing / Controller PCB',
      required: true,
    },
    {
      key: 'partNumber',
      label: 'Part Number (Optional)',
      type: 'text',
      placeholder: 'e.g. PRT-2026-412',
      required: false,
    },
    {
      key: 'vendorName',
      label: 'Vendor Name',
      type: 'text',
      placeholder: 'e.g. Apex Precision Metals',
      required: true,
    },
    {
      key: 'grnNumber',
      label: 'GRN (Optional)',
      type: 'text',
      placeholder: 'e.g. GRN-000472',
      required: false,
    },
    {
      key: 'receivedQty',
      label: 'Received Quantity',
      type: 'number',
      min: 1,
      placeholder: 'e.g. 50',
      required: true,
    },
  ],
};

function buildDeviceInspectionFormConfig(inspectionOptions = []) {
  return {
    showTitle: false,
    showDueDate: false,
    showTaskCode: false,
    showNotes: false,
    multiAssign: false,
    assignRequired: true,
    fields: [
      {
        key: 'deviceModel',
        label: 'Device / Model',
        type: 'text',
        placeholder: 'e.g. QF-Sensor Pro v3',
        required: true,
      },
      {
        key: 'deviceCategory',
        label: 'Device Category',
        type: 'select',
        options: ['New', 'Refurbished'],
        defaultValue: 'New',
        required: true,
      },
      {
        key: 'inspectionDescription',
        label: 'Inspection Description',
        type: 'select',
        options: inspectionOptions,
        defaultValue: inspectionOptions[0] || '',
        required: true,
      },
      {
        key: 'productionOrderNumber',
        label: 'Production Order No',
        type: 'text',
        placeholder: 'e.g. PO-2026-308 (optional)',
        required: false,
      },
    ],
  };
}

const DEVICE_STREAMLINED_SUBCATEGORIES = new Set([
  'Intermediate QC',
  'Final QC',
  'Final Visual Inspection',
]);

const MECHANICAL_INWARD_FORM_CONFIG = {
  ...INWARD_COMPONENT_FORM_CONFIG,
  fields: [
    ...INWARD_COMPONENT_FORM_CONFIG.fields,
    {
      key: 'drawingNumber',
      label: 'Drawing Number',
      type: 'text',
      placeholder: 'e.g. DWG-2026-101',
      required: false,
    },
    {
      key: 'revNumber',
      label: 'Rev Number',
      type: 'text',
      placeholder: 'e.g. Rev-02',
      required: false,
    },
  ],
};

const ELECTRICAL_INWARD_FORM_CONFIG = {
  ...INWARD_COMPONENT_FORM_CONFIG,
  fields: [
    ...INWARD_COMPONENT_FORM_CONFIG.fields,
    {
      key: 'mpnNumber',
      label: 'MPN Number',
      type: 'text',
      placeholder: 'e.g. MPN-88412-X',
      required: false,
    },
  ],
};

const SUBCATEGORY_FORM_CONFIG = {
  'Mechanical components Inward': MECHANICAL_INWARD_FORM_CONFIG,
  'Electrical & Electronics components Inward': ELECTRICAL_INWARD_FORM_CONFIG,
  'Bought - out (Consumables)': INWARD_COMPONENT_FORM_CONFIG,
  'Sub - Assembly QC': {
    showTitle: false,
    showDueDate: false,
    showTaskCode: false,
    fields: [
      {
        key: 'assemblyName',
        label: 'Assembly Name',
        type: 'text',
        placeholder: 'e.g. Sensor Core Module',
        required: true,
      },
      {
        key: 'deviceName',
        label: 'Device Name',
        type: 'text',
        placeholder: 'e.g. QF-Sensor Pro v3',
        required: true,
      },
      {
        key: 'vendorName',
        label: 'Vendor Name',
        type: 'text',
        placeholder: 'e.g. Orion Electronics Ltd.',
        required: false,
      },
      {
        key: 'workOrderNumber',
        label: 'Production Order / Work Order No',
        type: 'text',
        placeholder: 'e.g. WO-2026-104 (optional)',
        required: false,
      },
      {
        key: 'receivedQty',
        label: 'Received Quantity',
        type: 'number',
        min: 1,
        placeholder: 'e.g. 25',
        required: true,
      },
    ],
  },
  'Intermediate QC': buildDeviceInspectionFormConfig(['Assembly Line', 'Intermediate QC']),
  'Final QC': buildDeviceInspectionFormConfig(['Final Inspection']),
  'Final Visual Inspection': buildDeviceInspectionFormConfig(['Appearance Look']),
};

function getTaskFormConfig(categoryId, subCategory) {
  const override = SUBCATEGORY_FORM_CONFIG[subCategory];
  if (override) {
    return {
      showTitle: override.showTitle ?? true,
      showDueDate: override.showDueDate ?? true,
      showTaskCode: override.showTaskCode ?? true,
      showNotes: override.showNotes ?? true,
      multiAssign: Boolean(override.multiAssign),
      assignRequired: Boolean(override.assignRequired),
      fields: override.fields,
    };
  }
  const cat = TASK_CATEGORIES.find((c) => c.id === categoryId) || TASK_CATEGORIES[0];
  return {
    showTitle: true,
    titleOptions: cat.titleOptions || null,
    showDueDate: cat.showDueDate ?? true,
    showTaskCode: cat.showTaskCode ?? true,
    showNotes: true,
    multiAssign: false,
    assignRequired: false,
    fields: cat.fields,
  };
}

function createInitialDetails(categoryId, subCategory = getDefaultSubCategory(categoryId)) {
  const formConfig = getTaskFormConfig(categoryId, subCategory);
  const details = {};
  for (const f of formConfig.fields) {
    details[f.key] = f.defaultValue || '';
  }
  return details;
}

function createEmptyForm(
  categoryId = 'Inward Inspection',
  subCategory = getDefaultSubCategory(categoryId)
) {
  const resolvedSub = subCategory || getDefaultSubCategory(categoryId);
  const formConfig = getTaskFormConfig(categoryId, resolvedSub);
  return {
    title: '',
    taskCode: '',
    category: categoryId,
    subCategory: resolvedSub,
    priority: 'Medium',
    assignedTo: '',
    assignedToEmail: '',
    assignedInspectors: [],
    dueDate: formConfig.showDueDate ? new Date().toISOString().slice(0, 10) : '',
    description: '',
    details: createInitialDetails(categoryId, resolvedSub),
  };
}

function formatDetailsSummary(task) {
  const d = task?.details || {};
  if (task.category === 'Inward Inspection') {
    if (d.assemblyName || d.deviceName) {
      return [
        d.vendorName || d.supplierName,
        d.deviceName,
        task.subCategory === 'Sub - Assembly QC'
          ? d.workOrderNumber
          : d.workOrderNumber || d.grnNumber || d.poOrGrnNumber,
        d.receivedQty ? `Qty ${d.receivedQty}` : '',
      ]
        .filter(Boolean)
        .join(' · ');
    }
    if (d.partName || d.partNumber || d.receivedQty) {
      return [
        d.vendorName || d.supplierName,
        d.partNumber,
        d.grnNumber || d.poOrGrnNumber,
        d.receivedQty ? `Qty ${d.receivedQty}` : '',
      ]
        .filter(Boolean)
        .join(' · ');
    }
    return [d.supplierName, d.poOrGrnNumber, d.lotNumber ? `Lot ${d.lotNumber}` : '']
      .filter(Boolean)
      .join(' · ');
  }
  if (task.category === 'Device Inspection') {
    if (d.inspectionDescription || DEVICE_STREAMLINED_SUBCATEGORIES.has(task.subCategory)) {
      return [d.deviceModel, d.deviceCategory, d.inspectionDescription, d.productionOrderNumber]
        .filter(Boolean)
        .join(' · ');
    }
    return [d.deviceModel, d.deviceCategory, d.serialNumber, d.productionOrderNumber, d.testRigId]
      .filter(Boolean)
      .join(' · ');
  }
  if (task.category === 'Vendor-line Inspection') {
    return [d.vendorName || d.supplierName, d.lineContact || d.contactPerson].filter(Boolean).join(' · ');
  }
  return '';
}

function getCardDetailPairs(task) {
  const d = task?.details || {};
  if (task.category === 'Inward Inspection') {
    if (d.assemblyName || d.deviceName) {
      return [
        { label: 'Vendor', value: d.vendorName || d.supplierName || '—' },
        { label: 'Device / Assy', value: d.deviceName || d.assemblyName || '—' },
        {
          label:
            task.subCategory === 'Sub - Assembly QC' ? 'Prod / Work Order' : 'GRN / PO',
          value:
            task.subCategory === 'Sub - Assembly QC'
              ? d.workOrderNumber || '—'
              : d.grnNumber || d.poOrGrnNumber || '—',
        },
        {
          label: 'Quantity',
          value: d.receivedQty
            ? d.lotTotalQty
              ? `${d.receivedQty} / ${d.lotTotalQty} pcs`
              : `${d.receivedQty} pcs`
            : d.sampleQty
              ? d.lotTotalQty
                ? `${d.sampleQty} / ${d.lotTotalQty} pcs`
                : `${d.sampleQty} pcs`
              : '—',
        },
      ];
    }
    return [
      { label: 'Vendor', value: d.vendorName || d.supplierName || '—' },
      { label: 'Part / Lot', value: d.partNumber || d.lotNumber || d.partName || '—' },
      { label: 'GRN / PO', value: d.grnNumber || d.poOrGrnNumber || '—' },
      {
        label: 'Quantity',
        value: d.receivedQty
          ? d.lotTotalQty
            ? `${d.receivedQty} / ${d.lotTotalQty} pcs`
            : `${d.receivedQty} pcs`
          : d.sampleQty
            ? d.lotTotalQty
              ? `${d.sampleQty} / ${d.lotTotalQty} pcs`
              : `${d.sampleQty} pcs`
            : '—',
      },
    ];
  }
  if (task.category === 'Device Inspection') {
    if (d.inspectionDescription || DEVICE_STREAMLINED_SUBCATEGORIES.has(task.subCategory)) {
      return [
        { label: 'Device / Model', value: d.deviceModel || '—' },
        { label: 'Device Category', value: d.deviceCategory || 'New' },
        { label: 'Inspection', value: d.inspectionDescription || '—' },
        { label: 'Prod Order No', value: d.productionOrderNumber || '—' },
      ];
    }
    return [
      { label: 'Device Model', value: d.deviceModel || '—' },
      { label: 'Device Category', value: d.deviceCategory || 'New' },
      { label: 'Serial / Unit', value: d.serialNumber || '—' },
      { label: 'Prod Order No', value: d.productionOrderNumber || '—' },
      { label: 'Test Rig', value: d.testRigId || '—' },
      { label: 'Stage / FW', value: d.inspectionStage || d.firmwareVersion || '—' },
    ];
  }
  if (task.category === 'Vendor-line Inspection') {
    return [
      { label: 'Vendor Name', value: d.vendorName || d.supplierName || '—' },
      { label: 'Contact Person', value: d.lineContact || d.contactPerson || '—' },
    ];
  }
  return [];
}

function getInitials(name = 'U') {
  return String(name)
    .split(' ')
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
}

function createEmptySplitRows() {
  return [
    { assignedTo: '', assignedToEmail: '', qty: '' },
    { assignedTo: '', assignedToEmail: '', qty: '' },
  ];
}

function distributeQuantityEvenly(total, count) {
  const n = Math.max(1, count);
  if (!Number.isFinite(total) || total <= 0) {
    return Array.from({ length: n }, () => '');
  }
  if (Number.isInteger(total)) {
    const base = Math.floor(total / n);
    const rem = total % n;
    return Array.from({ length: n }, (_, idx) => String(base + (idx < rem ? 1 : 0)));
  }
  const each = Math.round((total / n) * 100) / 100;
  let running = 0;
  return Array.from({ length: n }, (_, idx) => {
    if (idx === n - 1) {
      return String(Math.round((total - running) * 100) / 100);
    }
    running += each;
    return String(each);
  });
}

const SUGGESTION_FIELD_KEYS = new Set([
  'vendorName',
  'supplierName',
  'partName',
  'assemblyName',
  'partNumber',
  'deviceModel',
  'deviceName',
]);

function collectUniqueSuggestions(items = [], extractors = []) {
  const seen = new Map();
  for (const item of items) {
    for (const extract of extractors) {
      const vals = extract(item);
      const list = Array.isArray(vals) ? vals : [vals];
      for (const raw of list) {
        const clean = String(raw || '').trim();
        if (!clean) continue;
        const lower = clean.toLowerCase();
        if (!seen.has(lower)) {
          seen.set(lower, clean);
        }
      }
    }
  }
  return Array.from(seen.values()).sort((a, b) => a.localeCompare(b));
}

export default function TasksPanel({
  items,
  ncrs = [],
  users = [],
  currentUser = null,
  loading = false,
  syncing = false,
  onSyncTasks,
  permissions,
  initialCategory = '',
  onCreate,
  onUpdate,
  onAccept,
  onDelete,
  onForceDeleteMany,
  onStatusChange,
  onOpenIir,
}) {
  const isAdmin = currentUser?.role === 'Administration';
  const [isFilterSyncing, setIsFilterSyncing] = useState(false);
  const filterSyncSeqRef = useRef(0);
  const [modalOpen, setModalOpen] = useState(false);
  const [modalStep, setModalStep] = useState('confirm');
  const [editingTask, setEditingTask] = useState(null);
  const [timelineTaskId, setTimelineTaskId] = useState('');
  const [bulkDeleteMode, setBulkDeleteMode] = useState(false);
  const [selectedTaskIds, setSelectedTaskIds] = useState([]);
  const [selectedCategory, setSelectedCategory] = useState(
    initialCategory || 'Inward Inspection'
  );
  const [selectedSubCategory, setSelectedSubCategory] = useState(() =>
    getDefaultSubCategory(initialCategory || 'Inward Inspection')
  );
  const [form, setForm] = useState(() =>
    createEmptyForm(
      initialCategory || 'Inward Inspection',
      getDefaultSubCategory(initialCategory || 'Inward Inspection')
    )
  );
  const [modalError, setModalError] = useState('');

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [priorityFilter, setPriorityFilter] = useState('All');
  const [assigneeFilter, setAssigneeFilter] = useState('All');
  const [assignmentScope, setAssignmentScope] = useState('All');
  const [dateFilter, setDateFilter] = useState('All');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [sortBy, setSortBy] = useState('recent');
  const [filterModalOpen, setFilterModalOpen] = useState(false);
  const [draftCategory, setDraftCategory] = useState('All');
  const [draftPriority, setDraftPriority] = useState('All');
  const [draftAssignee, setDraftAssignee] = useState('All');
  const [draftAssignmentScope, setDraftAssignmentScope] = useState('All');
  const [draftDate, setDraftDate] = useState('All');
  const [draftDateFrom, setDraftDateFrom] = useState('');
  const [draftDateTo, setDraftDateTo] = useState('');
  const [draftSortBy, setDraftSortBy] = useState('recent');
  const [lastAccessedById, setLastAccessedById] = useState(() => {
    try {
      const raw = localStorage.getItem('qms_task_last_accessed_v1');
      return raw ? JSON.parse(raw) || {} : {};
    } catch {
      return {};
    }
  });
  const [viewMode, setViewMode] = useState(() => {
    try {
      const saved = localStorage.getItem('qms_task_view_mode_v2');
      return ['table', 'grid', 'board', 'calendar', 'timeline'].includes(saved) ? saved : 'grid';
    } catch {
      return 'grid';
    }
  });
  const [calendarMonth, setCalendarMonth] = useState(() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  });
  const [currentPage, setCurrentPage] = useState(1);
  const PAGE_SIZE = 24;
  const statusTabsRef = useRef(null);
  const [openCardMenuId, setOpenCardMenuId] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [splitEnabled, setSplitEnabled] = useState(false);
  const [splitRows, setSplitRows] = useState(createEmptySplitRows);

  const ncrByTaskId = useMemo(() => {
    const map = new Map();
    for (const n of ncrs) {
      if (n?.taskId) map.set(n.taskId, n);
    }
    return map;
  }, [ncrs]);

  const timelineTask = useMemo(
    () => items.find((t) => t._id === timelineTaskId) || null,
    [items, timelineTaskId]
  );

  const inspectorSortedUsers = useMemo(() => {
    return [...users].sort((a, b) => {
      const aQc = a.role === 'QC Inspector' ? 0 : 1;
      const bQc = b.role === 'QC Inspector' ? 0 : 1;
      if (aQc !== bQc) return aQc - bQc;
      return String(a.name || '').localeCompare(String(b.name || ''));
    });
  }, [users]);

  useEffect(() => {
    if (initialCategory) {
      setSelectedCategory(initialCategory);
      setSelectedSubCategory(getDefaultSubCategory(initialCategory));
    }
  }, [initialCategory]);

  useEffect(() => {
    const existingIds = new Set(items.map((t) => t._id));
    setSelectedTaskIds((prev) => prev.filter((id) => existingIds.has(id)));
  }, [items]);

  useEffect(() => {
    if (!modalOpen || modalStep !== 'form') return undefined;
    const frameId = requestAnimationFrame(() => {
      const firstField = document.querySelector(
        '.modal-form-grid input:not([disabled]):not([type="hidden"]), .modal-form-grid .custom-select-trigger:not([disabled])'
      );
      firstField?.focus?.({ preventScroll: true });
      if (firstField?.tagName === 'INPUT' && typeof firstField.select === 'function') {
        firstField.select();
      }
    });
    return () => cancelAnimationFrame(frameId);
  }, [modalOpen, modalStep, selectedCategory, selectedSubCategory]);

  const canCreate = Boolean(permissions?.create);
  const canUpdate = Boolean(permissions?.update);

  const activeCategoryConfig =
    TASK_CATEGORIES.find((c) => c.id === selectedCategory) || TASK_CATEGORIES[0];

  const activeSubCategory = activeCategoryConfig.subCategories.includes(selectedSubCategory)
    ? selectedSubCategory
    : activeCategoryConfig.subCategories[0];

  const activeFormConfig = getTaskFormConfig(
    activeCategoryConfig.id,
    modalStep === 'form' ? form.subCategory : activeSubCategory
  );

  const isQcInspectorOnly = currentUser?.role === 'QC Inspector';
  const [dbMasterRefs, setDbMasterRefs] = useState({
    vendors: [],
    parts: [],
    devices: [],
    partNumbers: [],
    partNumberByPart: {},
  });

  useEffect(() => {
    let active = true;
    qmsApi
      .listMasterReferences()
      .then((res) => {
        if (!active || !res?.data) return;
        setDbMasterRefs({
          vendors: Array.isArray(res.data.vendors) ? res.data.vendors : [],
          parts: Array.isArray(res.data.parts) ? res.data.parts : [],
          devices: Array.isArray(res.data.devices) ? res.data.devices : [],
          partNumbers: Array.isArray(res.data.partNumbers) ? res.data.partNumbers : [],
          partNumberByPart:
            res.data.partNumberByPart && typeof res.data.partNumberByPart === 'object'
              ? res.data.partNumberByPart
              : {},
        });
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [items.length]);

  const fieldSuggestionsByKey = useMemo(() => {
    const cleanSorted = (baseList = []) => {
      const seen = new Map();
      for (const raw of baseList) {
        const clean = String(raw || '').trim();
        if (!clean) continue;
        const lower = clean.toLowerCase();
        if (!seen.has(lower)) seen.set(lower, clean);
      }
      return Array.from(seen.values()).sort((a, b) => a.localeCompare(b));
    };

    const vendors = cleanSorted(dbMasterRefs.vendors);
    const parts = cleanSorted(dbMasterRefs.parts);
    const devices = cleanSorted(dbMasterRefs.devices);
    const partNumbers = cleanSorted(dbMasterRefs.partNumbers);
    return {
      vendorName: vendors,
      supplierName: vendors,
      partName: parts,
      assemblyName: parts,
      partNumber: partNumbers,
      deviceModel: devices,
      deviceName: devices,
    };
  }, [dbMasterRefs]);

  const visibleItems = useMemo(
    () =>
      isQcInspectorOnly
        ? items.filter((task) => isTaskAssignee(task, currentUser) || !isTaskAssigned(task))
        : items,
    [items, isQcInspectorOnly, currentUser]
  );

  const assigneeFilterOptions = useMemo(() => {
    const names = new Set();
    let hasUnassigned = false;
    for (const task of visibleItems) {
      if (!isTaskAssigned(task)) {
        hasUnassigned = true;
        continue;
      }
      const list = Array.isArray(task.assignedInspectors) ? task.assignedInspectors : [];
      if (list.length > 0) {
        for (const a of list) {
          const n = String(a?.name || '').trim();
          if (n && n !== 'Unassigned') names.add(n);
        }
      } else if (task.assignedTo && task.assignedTo !== 'Unassigned') {
        names.add(String(task.assignedTo).trim());
      }
    }
    const sorted = Array.from(names).sort((a, b) => a.localeCompare(b));
    return ['All Assignees', ...(hasUnassigned ? ['Unassigned'] : []), ...sorted];
  }, [visibleItems]);

  const categoryFilterChoices = useMemo(() => {
    const cats = Array.from(
      new Set(visibleItems.map((t) => t.category).filter(Boolean))
    );
    return cats.map((id) => ({
      value: id,
      label: getCategoryDisplayLabel(id),
    }));
  }, [visibleItems]);

  function matchesTaskFilters(task, filters) {
    if (filters.category !== 'All' && task.category !== filters.category) {
      return false;
    }
    if (filters.priority !== 'All' && (task.priority || 'Medium') !== filters.priority) {
      return false;
    }
    if (isQcInspectorOnly && filters.assignmentScope !== 'All') {
      const assignedToMe = isTaskAssignee(task, currentUser);
      if (filters.assignmentScope === 'Assigned to Me' && !assignedToMe) return false;
      if (filters.assignmentScope === 'Unassigned' && isTaskAssigned(task)) return false;
    }
    if (filters.assignee !== 'All' && filters.assignee !== 'All Assignees') {
      if (filters.assignee === 'Unassigned') {
        if (isTaskAssigned(task)) return false;
      } else {
        const list = Array.isArray(task.assignedInspectors) ? task.assignedInspectors : [];
        const matchesAssignee =
          list.length > 0
            ? list.some((a) => String(a?.name || '').trim() === filters.assignee)
            : String(task.assignedTo || '').trim() === filters.assignee;
        if (!matchesAssignee) return false;
      }
    }
    if (filters.date !== 'All') {
      const rawDate = task.createdAt || task.updatedAt;
      const parsed = rawDate ? new Date(rawDate) : null;
      if (!parsed || Number.isNaN(parsed.getTime())) return false;
      const taskDay = new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
      const now = new Date();
      const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      if (filters.date === 'Today' && taskDay.getTime() !== todayStart.getTime()) {
        return false;
      }
      if (filters.date === 'Yesterday') {
        const yest = new Date(todayStart);
        yest.setDate(yest.getDate() - 1);
        if (taskDay.getTime() !== yest.getTime()) return false;
      }
      if (filters.date === 'Last 7 Days') {
        const sevenAgo = new Date(todayStart);
        sevenAgo.setDate(sevenAgo.getDate() - 6);
        if (taskDay.getTime() < sevenAgo.getTime()) return false;
      }
      if (filters.date === 'This Month') {
        if (
          parsed.getFullYear() !== now.getFullYear() ||
          parsed.getMonth() !== now.getMonth()
        ) {
          return false;
        }
      }
      if (filters.date === 'Custom') {
        const yyyy = parsed.getFullYear();
        const mm = String(parsed.getMonth() + 1).padStart(2, '0');
        const dd = String(parsed.getDate()).padStart(2, '0');
        const dayStr = `${yyyy}-${mm}-${dd}`;
        if (filters.dateFrom && dayStr < filters.dateFrom) return false;
        if (filters.dateTo && dayStr > filters.dateTo) return false;
      }
    }
    if (!filters.term) return true;
    const detailSummary = formatDetailsSummary(task).toLowerCase();
    const catLabel = getCategoryDisplayLabel(task.category).toLowerCase();
    return (
      task.taskCode.toLowerCase().includes(filters.term) ||
      (task.iirNumber || '').toLowerCase().includes(filters.term) ||
      task.title.toLowerCase().includes(filters.term) ||
      task.category.toLowerCase().includes(filters.term) ||
      catLabel.includes(filters.term) ||
      (task.subCategory || '').toLowerCase().includes(filters.term) ||
      (task.assignedTo || '').toLowerCase().includes(filters.term) ||
      (Array.isArray(task.assignedInspectors) &&
        task.assignedInspectors.some((a) =>
          String(a?.name || '').toLowerCase().includes(filters.term)
        )) ||
      (task.description || '').toLowerCase().includes(filters.term) ||
      detailSummary.includes(filters.term)
    );
  }

  const baseFiltered = useMemo(() => {
    const term = search.trim().toLowerCase();
    const activeFilters = {
      category: categoryFilter,
      priority: priorityFilter,
      assignee: assigneeFilter,
      assignmentScope,
      date: dateFilter,
      dateFrom,
      dateTo,
      term,
    };
    return visibleItems.filter((task) => matchesTaskFilters(task, activeFilters));
  }, [
    visibleItems,
    search,
    categoryFilter,
    priorityFilter,
    assigneeFilter,
    assignmentScope,
    isQcInspectorOnly,
    currentUser,
    dateFilter,
    dateFrom,
    dateTo,
  ]);

  const draftMatchCount = useMemo(() => {
    if (!filterModalOpen) return 0;
    const term = search.trim().toLowerCase();
    const draftFilters = {
      category: draftCategory,
      priority: draftPriority,
      assignee: draftAssignee,
      assignmentScope: draftAssignmentScope,
      date: draftDate,
      dateFrom: draftDateFrom,
      dateTo: draftDateTo,
      term,
    };
    return visibleItems.filter((task) => {
      if (statusFilter !== 'All' && task.status !== statusFilter) return false;
      return matchesTaskFilters(task, draftFilters);
    }).length;
  }, [
    filterModalOpen,
    visibleItems,
    search,
    statusFilter,
    draftCategory,
    draftPriority,
    draftAssignee,
    draftAssignmentScope,
    draftDate,
    draftDateFrom,
    draftDateTo,
    isQcInspectorOnly,
    currentUser,
  ]);

  const categoryCounts = useMemo(() => {
    const counts = { All: visibleItems.length };
    for (const task of visibleItems) {
      if (task.category) {
        counts[task.category] = (counts[task.category] || 0) + 1;
      }
    }
    return counts;
  }, [visibleItems]);

  const statusCounts = useMemo(() => {
    const counts = { All: baseFiltered.length, 'To Do': 0, 'In Progress': 0, Review: 0, Complete: 0 };
    for (const task of baseFiltered) {
      const st = task.status || 'To Do';
      if (counts[st] !== undefined) counts[st] += 1;
    }
    return counts;
  }, [baseFiltered]);

  const filtered = useMemo(() => {
    const statusOrder = { 'In Progress': 0, 'To Do': 1, Review: 2, Complete: 3 };
    const priorityOrder = { High: 0, Medium: 1, Low: 2 };
    const getAccessOrCreateMs = (t) =>
      Math.max(
        Number(lastAccessedById[t._id] || 0),
        new Date(t.updatedAt || 0).getTime() || 0,
        new Date(t.createdAt || 0).getTime() || 0
      );
    const list =
      statusFilter === 'All'
        ? baseFiltered
        : baseFiltered.filter((task) => (task.status || 'To Do') === statusFilter);
    return [...list].sort((a, b) => {
      if (sortBy === 'recent') {
        const diff = getAccessOrCreateMs(b) - getAccessOrCreateMs(a);
        if (diff !== 0) return diff;
      } else if (sortBy === 'newest') {
        const diff = (new Date(b.createdAt || 0).getTime() || 0) - (new Date(a.createdAt || 0).getTime() || 0);
        if (diff !== 0) return diff;
      } else if (sortBy === 'oldest') {
        const diff = (new Date(a.createdAt || 0).getTime() || 0) - (new Date(b.createdAt || 0).getTime() || 0);
        if (diff !== 0) return diff;
      } else if (sortBy === 'updated') {
        const diff = (new Date(b.updatedAt || 0).getTime() || 0) - (new Date(a.updatedAt || 0).getTime() || 0);
        if (diff !== 0) return diff;
      } else if (sortBy === 'priority') {
        const pDiff = (priorityOrder[a.priority || 'Medium'] ?? 9) - (priorityOrder[b.priority || 'Medium'] ?? 9);
        if (pDiff !== 0) return pDiff;
      } else if (sortBy === 'status') {
        const sDiff = (statusOrder[a.status || 'To Do'] ?? 9) - (statusOrder[b.status || 'To Do'] ?? 9);
        if (sDiff !== 0) return sDiff;
      } else if (sortBy === 'code') {
        const cDiff = String(a.taskCode || '').localeCompare(String(b.taskCode || ''));
        if (cDiff !== 0) return cDiff;
      }
      return getAccessOrCreateMs(b) - getAccessOrCreateMs(a);
    });
  }, [baseFiltered, statusFilter, sortBy, lastAccessedById]);

  const activePopoverFilterCount =
    (categoryFilter !== 'All' ? 1 : 0) +
    (priorityFilter !== 'All' ? 1 : 0) +
    (dateFilter !== 'All' ? 1 : 0) +
    (isQcInspectorOnly
      ? assignmentScope !== 'All'
        ? 1
        : 0
      : assigneeFilter !== 'All' && assigneeFilter !== 'All Assignees'
        ? 1
        : 0);

  const hasActiveFilters =
    statusFilter !== 'All' ||
    activePopoverFilterCount > 0 ||
    search.trim().length > 0;

  function getPresetDateBounds(preset) {
    const toIso = (d) => {
      const yyyy = d.getFullYear();
      const mm = String(d.getMonth() + 1).padStart(2, '0');
      const dd = String(d.getDate()).padStart(2, '0');
      return `${yyyy}-${mm}-${dd}`;
    };
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    if (preset === 'Today') {
      const iso = toIso(today);
      return { from: iso, to: iso };
    }
    if (preset === 'Yesterday') {
      const yest = new Date(today);
      yest.setDate(yest.getDate() - 1);
      const iso = toIso(yest);
      return { from: iso, to: iso };
    }
    if (preset === 'Last 7 Days') {
      const start = new Date(today);
      start.setDate(start.getDate() - 6);
      return { from: toIso(start), to: toIso(today) };
    }
    if (preset === 'This Month') {
      const start = new Date(now.getFullYear(), now.getMonth(), 1);
      return { from: toIso(start), to: toIso(today) };
    }
    return { from: '', to: '' };
  }

  function handleSelectDraftDatePreset(preset) {
    setDraftDate(preset);
    if (preset === 'All') {
      setDraftDateFrom('');
      setDraftDateTo('');
      return;
    }
    if (preset === 'Custom') {
      if (!draftDateFrom && !draftDateTo) {
        const bounds = getPresetDateBounds('Today');
        setDraftDateFrom(bounds.from);
        setDraftDateTo(bounds.to);
      }
      return;
    }
    const bounds = getPresetDateBounds(preset);
    setDraftDateFrom(bounds.from);
    setDraftDateTo(bounds.to);
  }

  function openFilterModal() {
    setDraftCategory(categoryFilter);
    setDraftPriority(priorityFilter);
    setDraftAssignee(assigneeFilter);
    setDraftAssignmentScope(assignmentScope);
    setDraftDate(dateFilter);
    if (dateFilter === 'Custom') {
      setDraftDateFrom(dateFrom);
      setDraftDateTo(dateTo);
    } else if (dateFilter !== 'All') {
      const bounds = getPresetDateBounds(dateFilter);
      setDraftDateFrom(bounds.from);
      setDraftDateTo(bounds.to);
    } else {
      setDraftDateFrom('');
      setDraftDateTo('');
    }
    setDraftSortBy(sortBy);
    setFilterModalOpen(true);
  }

  async function triggerRealtimeFilterSync() {
    if (typeof onSyncTasks !== 'function') return;
    const seq = ++filterSyncSeqRef.current;
    setIsFilterSyncing(true);
    try {
      await onSyncTasks();
    } catch {
      // Query client surfaces fetch errors; clear local syncing state
    } finally {
      if (filterSyncSeqRef.current === seq) {
        setIsFilterSyncing(false);
      }
    }
  }

  function applyFilterModal() {
    setCategoryFilter(draftCategory);
    setPriorityFilter(draftPriority);
    setAssigneeFilter(draftAssignee);
    setAssignmentScope(draftAssignmentScope);
    const effectiveDate =
      draftDate === 'Custom' && !draftDateFrom && !draftDateTo ? 'All' : draftDate;
    setDateFilter(effectiveDate);
    setDateFrom(effectiveDate === 'Custom' ? draftDateFrom : '');
    setDateTo(effectiveDate === 'Custom' ? draftDateTo : '');
    setSortBy(draftSortBy);
    setFilterModalOpen(false);
    triggerRealtimeFilterSync();
  }

  function resetDraftFilters() {
    setDraftCategory('All');
    setDraftPriority('All');
    setDraftAssignee('All');
    setDraftAssignmentScope('All');
    setDraftDate('All');
    setDraftDateFrom('');
    setDraftDateTo('');
    setDraftSortBy('recent');
  }

  function resetAllFilters() {
    setSearch('');
    setStatusFilter('All');
    setCategoryFilter('All');
    setPriorityFilter('All');
    setDateFilter('All');
    setDateFrom('');
    setDateTo('');
    setAssignmentScope('All');
    setAssigneeFilter('All');
    triggerRealtimeFilterSync();
  }

  function markTaskAccessed(taskId) {
    if (!taskId) return;
    const now = Date.now();
    setLastAccessedById((prev) => {
      const next = { ...prev, [taskId]: now };
      try {
        localStorage.setItem('qms_task_last_accessed_v1', JSON.stringify(next));
      } catch {
        // Ignore storage quota errors
      }
      return next;
    });
  }

  function handleOpenTaskIir(task) {
    if (task?._id) markTaskAccessed(task._id);
    onOpenIir?.(task);
  }

  function handleOpenTaskTimeline(task) {
    if (task?._id) markTaskAccessed(task._id);
    setTimelineTaskId(task?._id || '');
  }

  function handleChangeViewMode(nextMode) {
    setViewMode(nextMode);
    try {
      localStorage.setItem('qms_task_view_mode_v2', nextMode);
    } catch {
      // Ignore storage errors
    }
  }

  useEffect(() => {
    setCurrentPage(1);
  }, [
    search,
    statusFilter,
    categoryFilter,
    priorityFilter,
    dateFilter,
    dateFrom,
    dateTo,
    assignmentScope,
    assigneeFilter,
    sortBy,
  ]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);

  function goToPage(nextPage) {
    const clamped = Math.max(1, Math.min(totalPages, nextPage));
    if (clamped === safePage) return;
    setCurrentPage(clamped);
    if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
    triggerRealtimeFilterSync();
  }

  const pageNumbers = useMemo(() => {
    if (totalPages <= 7) {
      return Array.from({ length: totalPages }, (_, i) => i + 1);
    }
    const pages = new Set([1, totalPages, safePage, safePage - 1, safePage + 1]);
    if (safePage <= 3) {
      pages.add(2);
      pages.add(3);
      pages.add(4);
    }
    if (safePage >= totalPages - 2) {
      pages.add(totalPages - 1);
      pages.add(totalPages - 2);
      pages.add(totalPages - 3);
    }
    const sorted = Array.from(pages)
      .filter((p) => p >= 1 && p <= totalPages)
      .sort((a, b) => a - b);
    const result = [];
    for (let i = 0; i < sorted.length; i += 1) {
      if (i > 0 && sorted[i] - sorted[i - 1] > 1) {
        result.push(`ellipsis-${sorted[i - 1]}`);
      }
      result.push(sorted[i]);
    }
    return result;
  }, [totalPages, safePage]);
  const paginatedTasks = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filtered.slice(start, start + PAGE_SIZE);
  }, [filtered, safePage]);

  const statusTabIndicator = useSlidingTabIndicator(statusTabsRef, statusFilter);

  const teamAvatars = useMemo(() => {
    if (users.length > 0) {
      return users.slice(0, 3);
    }
    const uniqueNames = Array.from(
      new Set(items.map((t) => t.assignedTo).filter((n) => n && n !== 'Unassigned'))
    );
    return uniqueNames.slice(0, 3).map((name) => ({ id: name, name }));
  }, [users, items]);

  const extraTeamCount = Math.max(0, users.length - teamAvatars.length);

  const allowedTaskCategories = useMemo(() => {
    if (currentUser?.role === 'QC Engineer Vendor Line') {
      return TASK_CATEGORIES.filter((c) => c.id === 'Vendor-line Inspection');
    }
    if (currentUser?.role === 'QC Engineer') {
      return TASK_CATEGORIES.filter((c) =>
        ['Inward Inspection', 'Device Inspection'].includes(c.id)
      );
    }
    return TASK_CATEGORIES;
  }, [currentUser?.role]);

  function openCreateModal(categoryId = selectedCategory || 'Inward Inspection') {
    const requested = categoryId || 'Inward Inspection';
    const resolvedCategory = allowedTaskCategories.some((c) => c.id === requested)
      ? requested
      : allowedTaskCategories[0]?.id || 'Inward Inspection';
    const defaultSub = getDefaultSubCategory(resolvedCategory);
    setEditingTask(null);
    setSelectedCategory(resolvedCategory);
    setSelectedSubCategory(defaultSub);
    setForm(createEmptyForm(resolvedCategory, defaultSub));
    setSplitEnabled(false);
    setSplitRows(createEmptySplitRows());
    setModalError('');
    setModalStep(
      allowedTaskCategories.length === 1 && resolvedCategory === 'Vendor-line Inspection'
        ? 'form'
        : 'confirm'
    );
    setModalOpen(true);
  }

  function openEditModal(task) {
    if (task?._id) markTaskAccessed(task._id);
    const resolvedCategory = task.category || 'Inward Inspection';
    const resolvedSub = task.subCategory || getDefaultSubCategory(resolvedCategory);
    const matchedUser = users.find(
      (u) =>
        (task.assignedToEmail && u.email === task.assignedToEmail) ||
        (task.assignedTo && u.name === task.assignedTo)
    );
    const existingInspectors = getAssignedInspectorsList(task).map((item) => {
      const matched = users.find(
        (u) =>
          (item.email && u.email === item.email) ||
          (item.name && u.name.toLowerCase() === item.name.toLowerCase())
      );
      return {
        name: matched?.name || item.name,
        email: matched?.email || item.email || '',
      };
    });
    setEditingTask(task);
    setSplitEnabled(false);
    setSplitRows(createEmptySplitRows());
    setSelectedCategory(resolvedCategory);
    setSelectedSubCategory(resolvedSub);
    setForm({
      title: task.title || '',
      taskCode: task.taskCode || '',
      category: resolvedCategory,
      subCategory: resolvedSub,
      priority: task.priority || 'Medium',
      assignedTo:
        task.assignedTo && task.assignedTo !== 'Unassigned' ? task.assignedTo : '',
      assignedToEmail: task.assignedToEmail || matchedUser?.email || '',
      assignedInspectors: existingInspectors,
      dueDate: task.dueDate ? String(task.dueDate).slice(0, 10) : '',
      description: task.description || '',
      details: {
        ...createInitialDetails(resolvedCategory, resolvedSub),
        ...(task.details || {}),
      },
    });
    setModalError('');
    setModalStep('form');
    setModalOpen(true);
  }

  function handleSelectCategoryOption(categoryId) {
    setSelectedCategory(categoryId);
    setSelectedSubCategory(getDefaultSubCategory(categoryId));
  }

  function handleConfirmCategoryPath() {
    setModalError('');
    if (activeCategoryConfig.subCategories.length === 0) {
      setSelectedSubCategory('');
      setForm(createEmptyForm(activeCategoryConfig.id, ''));
      setSplitEnabled(false);
      setSplitRows(createEmptySplitRows());
      setModalStep('form');
      return;
    }
    setSelectedSubCategory((prev) =>
      activeCategoryConfig.subCategories.includes(prev)
        ? prev
        : getDefaultSubCategory(activeCategoryConfig.id)
    );
    setModalStep('subcategory');
  }

  function handleConfirmSubCategoryPath() {
    if (!activeSubCategory) {
      reportAlert(
        setModalError,
        `Please select a sub-category for ${activeCategoryConfig.label}.`,
        'Task Setup Required'
      );
      return;
    }
    setModalError('');
    setForm(createEmptyForm(activeCategoryConfig.id, activeSubCategory));
    setSplitEnabled(false);
    setSplitRows(createEmptySplitRows());
    setModalStep('form');
  }

  const qtyField = activeFormConfig.fields.find(
    (f) => f.key === 'receivedQty' || f.key === 'sampleQty'
  );
  const canSplitQty = !editingTask && Boolean(qtyField);

  useEffect(() => {
    const key = buildDraftKey('create_task', currentUser?.email || 'anon');
    const saved = readDraft(key);
    if (saved?.data?.modalOpen && saved.data.modalStep === 'form' && saved.data.form) {
      if (saved.data.selectedCategory) setSelectedCategory(saved.data.selectedCategory);
      if (saved.data.selectedSubCategory !== undefined) {
        setSelectedSubCategory(saved.data.selectedSubCategory);
      }
      setForm(saved.data.form);
      setSplitEnabled(Boolean(saved.data.splitEnabled));
      if (Array.isArray(saved.data.splitRows) && saved.data.splitRows.length > 0) {
        setSplitRows(saved.data.splitRows);
      }
      setModalStep('form');
      setModalOpen(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (editingTask) return;
    const key = buildDraftKey('create_task', currentUser?.email || 'anon');
    if (!modalOpen) {
      clearDraft(key);
      return;
    }
    if (modalStep !== 'form') return;
    const timer = window.setTimeout(() => {
      writeDraft(key, {
        modalOpen: true,
        modalStep,
        selectedCategory,
        selectedSubCategory,
        form,
        splitEnabled,
        splitRows,
      });
    }, 350);
    return () => window.clearTimeout(timer);
  }, [
    editingTask,
    modalOpen,
    modalStep,
    selectedCategory,
    selectedSubCategory,
    form,
    splitEnabled,
    splitRows,
    currentUser?.email,
  ]);
  const totalLotQtyNum = qtyField ? Number(form.details?.[qtyField.key] || 0) : 0;
  const hasValidTotalQty = Number.isFinite(totalLotQtyNum) && totalLotQtyNum > 0;
  const allocatedSplitQty = splitRows.reduce((sum, row) => {
    const n = Number(row?.qty || 0);
    return Number.isFinite(n) && n > 0 ? sum + n : sum;
  }, 0);
  const remainingSplitQty = hasValidTotalQty ? totalLotQtyNum - allocatedSplitQty : 0;

  function handleToggleSplitMode(enable) {
    setModalError('');
    if (!enable) {
      setSplitEnabled(false);
      return;
    }
    setSplitEnabled(true);
    setSplitRows((prev) => {
      const baseRows = prev.length >= 2 ? prev : createEmptySplitRows();
      const firstEmail = form.assignedToEmail || baseRows[0]?.assignedToEmail || '';
      const firstName = form.assignedTo || baseRows[0]?.assignedTo || '';
      const qtys = hasValidTotalQty
        ? distributeQuantityEvenly(totalLotQtyNum, baseRows.length)
        : baseRows.map((r) => r.qty || '');
      return baseRows.map((row, idx) => ({
        assignedTo: idx === 0 && !row.assignedTo ? firstName : row.assignedTo,
        assignedToEmail: idx === 0 && !row.assignedToEmail ? firstEmail : row.assignedToEmail,
        qty: qtys[idx],
      }));
    });
  }

  function handleEvenSplit() {
    setModalError('');
    if (!hasValidTotalQty) {
      reportAlert(
        setModalError,
        `Enter ${qtyField?.label || 'Quantity'} (> 0) above first.`,
        'Split Quantity'
      );
      return;
    }
    setSplitRows((prev) => {
      const qtys = distributeQuantityEvenly(totalLotQtyNum, prev.length);
      return prev.map((row, idx) => ({ ...row, qty: qtys[idx] }));
    });
  }

  function addSplitRow() {
    setModalError('');
    setSplitRows((prev) => [
      ...prev,
      {
        assignedTo: '',
        assignedToEmail: '',
        qty: remainingSplitQty > 0 ? String(remainingSplitQty) : '',
      },
    ]);
  }

  function removeSplitRow(idx) {
    setModalError('');
    setSplitRows((prev) => (prev.length <= 2 ? prev : prev.filter((_, i) => i !== idx)));
  }

  function updateSplitRowAssignee(idx, nextEmail) {
    setModalError('');
    const matched = inspectorSortedUsers.find((u) => u.email === nextEmail);
    setSplitRows((prev) =>
      prev.map((row, i) =>
        i === idx
          ? {
              ...row,
              assignedTo: matched ? matched.name : '',
              assignedToEmail: matched ? matched.email : '',
            }
          : row
      )
    );
  }

  function updateSplitRowQty(idx, value) {
    setModalError('');
    setSplitRows((prev) => prev.map((row, i) => (i === idx ? { ...row, qty: value } : row)));
  }

  function updateDetailField(key, value) {
    setForm((prev) => {
      const nextDetails = {
        ...prev.details,
        [key]: value,
      };
      if (key === 'partName' || key === 'assemblyName') {
        const lookupKey = String(value || '').trim().toLowerCase();
        const linkedPartNo = lookupKey ? dbMasterRefs.partNumberByPart?.[lookupKey] : '';
        if (linkedPartNo) {
          nextDetails.partNumber = linkedPartNo;
        }
      }
      return {
        ...prev,
        details: nextDetails,
      };
    });
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setModalError('');
    if (activeFormConfig.showTitle && !form.title.trim()) {
      reportAlert(setModalError, 'Task title is required.', 'Task Validation');
      return;
    }

    if (activeCategoryConfig.subCategories.length > 0 && !form.subCategory) {
      reportAlert(
        setModalError,
        `Sub-category is required for ${activeCategoryConfig.label}.`,
        'Task Validation'
      );
      return;
    }

    for (const field of activeFormConfig.fields) {
      const rawValue = String(form.details?.[field.key] || '').trim();
      if (field.required && !rawValue) {
        reportAlert(
          setModalError,
          `${field.label} is required for ${form.subCategory}.`,
          'Task Validation'
        );
        return;
      }
      if (field.key === 'grnNumber' && rawValue && !isValidGrnNumber(rawValue)) {
        reportAlert(
          setModalError,
          'GRN Number must match format GRN- followed by 1 to 10 digits (e.g. GRN-000472).',
          'Task Validation'
        );
        return;
      }
      if (field.type === 'number' && rawValue) {
        const numericVal = Number(rawValue);
        if (!Number.isFinite(numericVal) || numericVal <= 0) {
          reportAlert(setModalError, `${field.label} must be greater than 0.`, 'Task Validation');
          return;
        }
      }
    }

    if (
      activeFormConfig.assignRequired &&
      (!Array.isArray(form.assignedInspectors) || form.assignedInspectors.length === 0) &&
      !String(form.assignedTo || '').trim()
    ) {
      reportAlert(
        setModalError,
        `Select at least one QC inspector for ${form.subCategory}.`,
        'Task Validation'
      );
      return;
    }

    const derivedTitle = form.title.trim()
      ? form.title.trim()
      : form.details?.assemblyName
        ? form.details?.deviceName
          ? `${form.details.assemblyName.trim()} (${form.details.deviceName.trim()})`
          : form.details.assemblyName.trim()
        : form.details?.partName?.trim()
          ? form.details?.partNumber?.trim()
            ? `${form.details.partName.trim()} (${form.details.partNumber.trim()})`
            : form.details.partName.trim()
          : form.details?.deviceModel?.trim()
            ? form.details?.inspectionDescription?.trim()
              ? `${form.details.deviceModel.trim()} (${form.details.inspectionDescription.trim()})`
              : form.details.deviceModel.trim()
            : form.subCategory;

    let splitPayload = null;
    if (canSplitQty && splitEnabled) {
      if (!hasValidTotalQty) {
        reportAlert(
          setModalError,
          `Enter a valid ${qtyField.label} (> 0) before splitting quantities.`,
          'Split Quantity'
        );
        return;
      }
      if (splitRows.length < 2) {
        reportAlert(
          setModalError,
          'Add at least 2 QC inspectors to split quantities.',
          'Split Quantity'
        );
        return;
      }
      const seenAssignees = new Set();
      let splitSum = 0;
      const cleanedRows = [];
      for (let i = 0; i < splitRows.length; i += 1) {
        const entry = splitRows[i];
        const cleanEmail = String(entry?.assignedToEmail || '').trim().toLowerCase();
        const cleanName = String(entry?.assignedTo || '').trim();
        if (!cleanEmail && !cleanName) {
          reportAlert(
            setModalError,
            `Select a QC inspector for split row #${i + 1}.`,
            'Split Quantity'
          );
          return;
        }
        const uniqueKey = cleanEmail || cleanName.toLowerCase();
        if (seenAssignees.has(uniqueKey)) {
          reportAlert(
            setModalError,
            `Inspector "${cleanName || cleanEmail}" can only appear once.`,
            'Split Quantity'
          );
          return;
        }
        seenAssignees.add(uniqueKey);
        const qtyNum = Number(entry?.qty);
        if (!Number.isFinite(qtyNum) || qtyNum <= 0) {
          reportAlert(
            setModalError,
            `Enter a valid quantity (> 0) for ${cleanName || `row #${i + 1}`}.`,
            'Split Quantity'
          );
          return;
        }
        splitSum += qtyNum;
        cleanedRows.push({
          assignedTo: cleanName,
          assignedToEmail: cleanEmail,
          qty: qtyNum,
        });
      }
      if (Math.abs(splitSum - totalLotQtyNum) > 1e-6) {
        reportAlert(
          setModalError,
          `Split quantities total (${splitSum}) must equal ${qtyField.label} (${totalLotQtyNum}).`,
          'Split Quantity'
        );
        return;
      }
      splitPayload = cleanedRows;
    }

    setSubmitting(true);
    try {
      const { assignedInspectors: _unusedInspectors, ...baseCreatePayload } = form;
      if (editingTask) {
        await onUpdate(editingTask._id, {
          title: derivedTitle,
          subCategory: form.subCategory,
          priority: form.priority,
          assignedTo: form.assignedTo,
          assignedToEmail: form.assignedToEmail,
          ...(activeFormConfig.multiAssign
            ? { assignedInspectors: form.assignedInspectors }
            : {
                assignedInspectors: form.assignedTo
                  ? [{ name: form.assignedTo, email: form.assignedToEmail }]
                  : [],
              }),
          dueDate: activeFormConfig.showDueDate ? form.dueDate : '',
          description: activeFormConfig.showNotes ? form.description : '',
          details: form.details,
        });
      } else {
        await onCreate({
          ...baseCreatePayload,
          title: derivedTitle,
          dueDate: activeFormConfig.showDueDate ? form.dueDate : '',
          taskCode: activeFormConfig.showTaskCode ? form.taskCode : '',
          description: activeFormConfig.showNotes ? form.description : '',
          category: activeCategoryConfig.id,
          subCategory: form.subCategory,
          ...(activeFormConfig.multiAssign
            ? { assignedInspectors: form.assignedInspectors }
            : {
                assignedInspectors: form.assignedTo
                  ? [{ name: form.assignedTo, email: form.assignedToEmail }]
                  : [],
              }),
          ...(splitPayload ? { splitAssignments: splitPayload } : {}),
        });
      }
      setEditingTask(null);
      setModalOpen(false);
      if (!editingTask) {
        clearDraft(buildDraftKey('create_task', currentUser?.email || 'anon'));
      }
    } catch (err) {
      setModalError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  function getTaskCardMeta(task) {
    const colMeta = KANBAN_COLUMNS.find((c) => c.id === task.status) || KANBAN_COLUMNS[0];
    const progressCount = colMeta.progress;
    const stageIdx = TASK_STAGES.indexOf(task.status);
    const nextStage =
      stageIdx >= 0 && stageIdx < TASK_STAGES.length - 1 ? TASK_STAGES[stageIdx + 1] : null;
    const detailPairs = getCardDetailPairs(task);
    const iirChecksCount = task.iirReport?.checks?.length || 0;
    const dueDateLabel = task.dueDate ? String(task.dueDate).slice(0, 10) : '';
    const hasWorkAccess = canUserWorkOnTask(task, currentUser);
    const isAssigner = isTaskAssigner(task, currentUser);
    const isAssignee = isTaskAssignee(task, currentUser);
    const accepted = isTaskAccepted(task);
    const canAccept = canUpdate && !accepted && (isAssignee || !isTaskAssigned(task));
    const canWork = canUpdate && hasWorkAccess;
    const canEdit = canUpdate && isAssigner;
    const canDelete = canAssignerDeleteTask(task, currentUser);
    const canDownloadReport = Boolean(
      (task.iirNumber && task.status !== 'To Do') || task.iirReport
    );
    const isRestricted = (isTaskAssigned(task) || accepted) && !hasWorkAccess;
    const linkedNcr = ncrByTaskId.get(task._id) || null;
    const overview = getTaskOverview(task, linkedNcr);
    const assignerLabel = task.assignedByName || task.assignedBy || task.createdBy || '';
    const isSelectedForDelete =
      isAdmin && bulkDeleteMode && selectedTaskIds.includes(task._id);
    const isPendingAssignedToInspector =
      ['QC Inspector', 'Tester'].includes(currentUser?.role) &&
      ['To Do', 'In Progress'].includes(task.status) &&
      isTaskAssignee(task, currentUser);
    const docShort =
      task.category === 'Device Inspection'
        ? 'FIR'
        : task.category === 'Vendor-line Inspection'
          ? 'VIR'
          : 'IIR';
    const catMeta = TASK_CATEGORIES.find((c) => c.id === task.category);
    return {
      colMeta,
      progressCount,
      nextStage,
      detailPairs,
      iirChecksCount,
      dueDateLabel,
      hasWorkAccess,
      isAssigner,
      isAssignee,
      accepted,
      canAccept,
      canWork,
      canEdit,
      canDelete,
      canDownloadReport,
      isRestricted,
      overview,
      assignerLabel,
      isSelectedForDelete,
      isPendingAssignedToInspector,
      docShort,
      catMeta,
    };
  }

  function renderTaskTableRow(task) {
    const m = getTaskCardMeta(task);
    const assigneesList = getAssignedInspectorsList(task);
    const assigneesLabel = getTaskAssigneesLabel(task);
    const avatarLabel =
      assigneesList.length > 1
        ? `${assigneesList.length} QC`
        : getInitials(assigneesLabel || 'U');

    return (
      <tr
        key={task._id}
        className={`tm-table-row ${
          m.isSelectedForDelete ? 'is-selected-for-delete' : ''
        } ${m.isPendingAssignedToInspector ? 'is-inspector-pending' : ''}`}
      >
        {isAdmin && bulkDeleteMode && (
          <td className="tm-td-check">
            <input
              type="checkbox"
              aria-label={`Select ${task.taskCode} for force delete`}
              checked={m.isSelectedForDelete}
              onChange={(e) => {
                const checked = e.target.checked;
                setSelectedTaskIds((prev) =>
                  checked ? [...prev, task._id] : prev.filter((id) => id !== task._id)
                );
              }}
            />
          </td>
        )}
        <td>
          <div className="tm-td-ref">
            <span className="kb-code-pill">{task.taskCode}</span>
            {task.iirNumber && <span className="tm-iir-badge">{task.iirNumber}</span>}
            {Number(task.splitGroup?.total || 0) > 1 && (
              <span className="tm-split-badge" style={{ fontSize: '0.68rem', padding: '1px 6px' }}>
                Lot {task.splitGroup.index}/{task.splitGroup.total}
              </span>
            )}
          </div>
        </td>
        <td>
          <button
            type="button"
            className="tm-table-title-btn"
            onClick={() => handleOpenTaskIir(task)}
            title={`Open ${task.title}`}
          >
            {task.title}
          </button>
          <div className="tm-table-cat-sub">
            <span className={`tm-cat-pill ${m.catMeta?.toneClass || 'tm-cat-inward'}`}>
              {getCategoryDisplayLabel(task.category)}
            </span>
            {task.subCategory && <span className="tm-sub-text">{task.subCategory}</span>}
          </div>
        </td>
        <td>
          <div className="tm-table-details">
            {m.detailPairs.slice(0, 3).map((d) => (
              <span key={d.label} className="tm-table-detail-chip">
                <strong>{d.label}:</strong> {d.value}
              </span>
            ))}
          </div>
        </td>
        <td>
          <div
            className="kb-assignee"
            title={
              m.assignerLabel
                ? `Assigned to ${assigneesLabel} by ${m.assignerLabel}`
                : assigneesLabel
            }
          >
            <span className="kb-assignee-avatar">{avatarLabel}</span>
            <span className="kb-assignee-name">{assigneesLabel}</span>
          </div>
        </td>
        <td>
          <span
            className={`kb-priority-pill priority-${(task.priority || 'Medium').toLowerCase()}`}
          >
            {task.priority || 'Medium'}
          </span>
        </td>
        <td>
          <div className="tm-table-status-cell">
            <span className={`kb-status-pill ${m.colMeta.headClass}`}>
              <span className={`kb-dot ${m.colMeta.dotClass}`} aria-hidden="true" />
              <span>{m.colMeta.label}</span>
            </span>
            <span className="tm-table-stage-hint">{m.overview.stageHeadline}</span>
          </div>
        </td>
        <td>
          <div className="tm-table-actions">
            {task.status === 'Complete' ? (
              <button
                type="button"
                className="kb-advance-btn is-view-iir"
                onClick={() => handleOpenTaskIir(task)}
              >
                <FileCheck2 size={12} strokeWidth={1.85} aria-hidden="true" />
                <span>View {m.docShort}</span>
              </button>
            ) : m.canAccept ? (
              <button
                type="button"
                className="kb-advance-btn is-accept"
                onClick={() => onAccept?.(task)}
              >
                <Check size={12} strokeWidth={2.2} aria-hidden="true" />
                <span>Accept</span>
              </button>
            ) : m.canWork ? (
              <button
                type="button"
                className="kb-advance-btn is-iir"
                onClick={() => handleOpenTaskIir(task)}
              >
                <ClipboardCheck size={12} strokeWidth={1.9} aria-hidden="true" />
                <span>
                  {task.status === 'Review'
                    ? `Review ${m.docShort}`
                    : m.iirChecksCount > 0 || task.iirReport?.sampledQty > 0
                      ? 'Continue QC'
                      : 'Start QC'}
                </span>
              </button>
            ) : (
              <button
                type="button"
                className="kb-advance-btn is-view-iir"
                onClick={() => handleOpenTaskIir(task)}
              >
                <Eye size={12} strokeWidth={1.85} aria-hidden="true" />
                <span>View {m.docShort}</span>
              </button>
            )}

            <button
              type="button"
              className="kb-advance-btn"
              onClick={() => handleOpenTaskTimeline(task)}
              title="Timeline & Overview"
            >
              <Clock size={12} strokeWidth={1.85} aria-hidden="true" />
            </button>

            {m.canDownloadReport && (
              <button
                type="button"
                className="kb-advance-btn"
                onClick={() => downloadIirPdfReport(task)}
                title={`Download ${m.docShort} PDF`}
              >
                <FileDown size={12} strokeWidth={1.85} aria-hidden="true" />
              </button>
            )}

            {m.canEdit && (
              <button
                type="button"
                className="kb-advance-btn"
                onClick={() => openEditModal(task)}
                title="Edit task"
              >
                <Pencil size={12} strokeWidth={1.85} aria-hidden="true" />
              </button>
            )}

            {m.canDelete && (
              <button
                type="button"
                className="kb-advance-btn"
                style={{ color: '#b91c1c' }}
                onClick={() => onDelete?.(task._id, task.taskCode)}
                title="Delete unaccepted task"
              >
                <Trash2 size={12} strokeWidth={1.85} aria-hidden="true" />
              </button>
            )}
          </div>
        </td>
      </tr>
    );
  }

  function renderTaskCard(task) {
    const colMeta = KANBAN_COLUMNS.find((c) => c.id === task.status) || KANBAN_COLUMNS[0];
    const progressCount = colMeta.progress;
    const stageIdx = TASK_STAGES.indexOf(task.status);
    const nextStage =
      stageIdx >= 0 && stageIdx < TASK_STAGES.length - 1 ? TASK_STAGES[stageIdx + 1] : null;
    const detailPairs = getCardDetailPairs(task);
    const essentialPairs = detailPairs
      .filter((pair) => pair.value && String(pair.value).trim() !== '' && pair.value !== '—')
      .slice(0, 4);
    const reportShort =
      task.category === 'Device Inspection'
        ? 'FIR'
        : task.category === 'Vendor-line Inspection'
          ? 'VIR'
          : 'IIR';
    const dueDateLabel = task.dueDate ? String(task.dueDate).slice(0, 10) : '';
    const menuOpen = openCardMenuId === task._id;
    const hasWorkAccess = canUserWorkOnTask(task, currentUser);
    const isAssigner = isTaskAssigner(task, currentUser);
    const isAssignee = isTaskAssignee(task, currentUser);
    const accepted = isTaskAccepted(task);
    const canAccept = canUpdate && !accepted && (isAssignee || !isTaskAssigned(task));
    const canWork = canUpdate && hasWorkAccess;
    const canEdit = canUpdate && isAssigner;
    const canDelete = canAssignerDeleteTask(task, currentUser);
    const canDownloadReport = Boolean(
      (task.iirNumber && task.status !== 'To Do') || task.iirReport
    );
    const isRestricted = (isTaskAssigned(task) || accepted) && !hasWorkAccess;
    const linkedNcr = ncrByTaskId.get(task._id) || null;
    const overview = getTaskOverview(task, linkedNcr);
    const assignerLabel = task.assignedByName || task.assignedBy || task.createdBy || '';
    const isSelectedForDelete =
      isAdmin && bulkDeleteMode && selectedTaskIds.includes(task._id);
    const isPendingAssignedToInspector =
      ['QC Inspector', 'Tester'].includes(currentUser?.role) &&
      ['To Do', 'In Progress'].includes(task.status) &&
      isTaskAssignee(task, currentUser);

    return (
      <article
        key={task._id}
        className={`kb-card tm-clean-card ${
          isPendingAssignedToInspector ? 'is-inspector-pending' : ''
        } ${isSelectedForDelete ? 'is-selected-for-delete' : ''}`.trim()}
      >
        {/* Row 1: Identifiers + Status & Menu */}
        <div className="tm-card-top">
          <div className="tm-card-id-group">
            {isAdmin && bulkDeleteMode && (
              <label
                className="kb-select-check-label"
                title={`Select ${task.taskCode} for force delete`}
              >
                <input
                  type="checkbox"
                  className="kb-select-checkbox"
                  aria-label={`Select ${task.taskCode}`}
                  checked={isSelectedForDelete}
                  onChange={() =>
                    setSelectedTaskIds((prev) =>
                      prev.includes(task._id)
                        ? prev.filter((id) => id !== task._id)
                        : [...prev, task._id]
                    )
                  }
                />
              </label>
            )}
            {task.iirNumber ? (
              <span className="tm-iir-badge" title={`Assigned ${reportShort} Number`}>
                {task.iirNumber}
              </span>
            ) : (
              <span
                className="tm-iir-pending-badge"
                title={`${reportShort} number is generated once inspection is accepted`}
              >
                {reportShort} Ref No Allotment is Pending
              </span>
            )}
            {task.splitGroup?.total > 1 && (
              <span
                className="tm-split-badge"
                title={`Split lot ${task.splitGroup.part} of ${task.splitGroup.total}`}
              >
                {task.splitGroup.part}/{task.splitGroup.total}
              </span>
            )}
          </div>

          <div className="tm-card-status-group">
            <span
              className={`tm-card-priority-dot ${PRIORITY_TAG_CLASS[task.priority] || ''}`}
              title={`${task.priority || 'Medium'} Priority`}
            />
            <span className={`kb-status-pill ${colMeta.countClass}`}>
              <span className={`kb-col-dot ${colMeta.dotClass}`} />
              <span>{task.status}</span>
            </span>
            <div className="kb-menu-wrap">
              <button
                type="button"
                className="kb-dots-btn"
                aria-label={`Options for ${task.taskCode}`}
                onClick={() => setOpenCardMenuId((prev) => (prev === task._id ? '' : task._id))}
              >
                <MoreHorizontal size={16} strokeWidth={1.75} aria-hidden="true" />
              </button>
              {menuOpen && (
                <div className="kb-card-menu" role="menu">
                  {canAccept && (
                    <button
                      type="button"
                      className="kb-menu-action-item"
                      onClick={() => {
                        setOpenCardMenuId('');
                        onAccept?.(task);
                      }}
                    >
                      <Check size={13} strokeWidth={2} aria-hidden="true" />
                      <span>Accept Task</span>
                    </button>
                  )}
                  {canWork && accepted && task.status !== 'Complete' && (
                    <button
                      type="button"
                      className="kb-menu-action-item"
                      onClick={() => {
                        setOpenCardMenuId('');
                        handleOpenTaskIir(task);
                      }}
                    >
                      <ClipboardCheck size={13} strokeWidth={1.75} aria-hidden="true" />
                      <span>
                        {task.status === 'Review'
                          ? `Review ${reportShort}`
                          : `Work / Complete ${reportShort}`}
                      </span>
                    </button>
                  )}
                  {canDownloadReport && (
                    <button
                      type="button"
                      className="kb-menu-action-item"
                      onClick={() => {
                        setOpenCardMenuId('');
                        downloadIirPdfReport(task);
                      }}
                    >
                      <FileDown size={13} strokeWidth={1.75} aria-hidden="true" />
                      <span>Download {reportShort} (PDF)</span>
                    </button>
                  )}
                  <button
                    type="button"
                    className="kb-menu-action-item"
                    onClick={() => {
                      setOpenCardMenuId('');
                      handleOpenTaskTimeline(task);
                    }}
                  >
                    <Clock size={13} strokeWidth={1.75} aria-hidden="true" />
                    <span>Overview &amp; Timeline</span>
                  </button>
                  {canEdit && (
                    <button
                      type="button"
                      className="kb-menu-action-item"
                      onClick={() => {
                        setOpenCardMenuId('');
                        openEditModal(task);
                      }}
                    >
                      <Pencil size={13} strokeWidth={1.75} aria-hidden="true" />
                      <span>Edit Task</span>
                    </button>
                  )}
                  {canWork && accepted && nextStage && (
                    <button
                      type="button"
                      onClick={() => {
                        setOpenCardMenuId('');
                        onStatusChange(task._id, nextStage);
                      }}
                    >
                      Move to {nextStage} →
                    </button>
                  )}
                  {canDelete && (
                    <button
                      type="button"
                      className="is-danger"
                      onClick={() => {
                        setOpenCardMenuId('');
                        onDelete?.(task._id, task.taskCode);
                      }}
                    >
                      Delete Task
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Row 2: Title + Category Subtitle */}
        <div className="tm-card-head">
          <h3 className="tm-card-title" title={task.title}>
            {task.title}
          </h3>
          <div className="tm-card-subline">
            <span>{getCategoryDisplayLabel(task.category)}</span>
            {task.subCategory && (
              <>
                <span className="tm-card-dot-sep" aria-hidden="true">·</span>
                <span>{task.subCategory}</span>
              </>
            )}
            {task.iirReport?.ncrNumber && (
              <span className="tm-ncr-badge" title="Linked Non-Conformance Report">
                {task.iirReport.ncrNumber}
              </span>
            )}
            {task.iirReport?.drnNumber && (
              <span className="tm-drn-badge" title="Delivery Rejection Note">
                {task.iirReport.drnNumber}
              </span>
            )}
          </div>
        </div>

        {/* Row 3: Essential Non-Empty Details */}
        {essentialPairs.length > 0 && (
          <div className="tm-card-meta-grid">
            {essentialPairs.map((pair) => (
              <div key={pair.label} className="tm-card-meta-item">
                <span className="tm-card-meta-label">{pair.label}</span>
                <span className="tm-card-meta-value" title={pair.value}>
                  {pair.value}
                </span>
              </div>
            ))}
          </div>
        )}

        {/* Row 4: Progress + Actionable Status Note */}
        <div className="tm-card-progress-wrap">
          <div className="tm-card-progress-meta">
            <span className={`tm-card-next-note is-${overview.tone}`} title={overview.summary}>
              {overview.label}
            </span>
            <span className="tm-card-progress-frac">
              {dueDateLabel ? `Due ${dueDateLabel} · ` : ''}
              <strong>{progressCount}/4</strong>
            </span>
          </div>
          <div className="kb-progress-segments">
            {[1, 2, 3, 4].map((step) => (
              <span
                key={step}
                className={`kb-progress-bar ${
                  step <= progressCount
                    ? `is-filled stage-${colMeta.id.toLowerCase().replace(/\s+/g, '-')}`
                    : ''
                }`}
              />
            ))}
          </div>
        </div>

        {/* Row 5: Assignee + Primary Action */}
        <div className="kb-card-footer tm-card-footer">
          {(() => {
            const assigneesList = getAssignedInspectorsList(task);
            const assigneesLabel = getTaskAssigneesLabel(task);
            const avatarLabel =
              assigneesList.length > 1
                ? `${assigneesList.length} QC`
                : getInitials(assigneesLabel || 'U');
            return (
              <div
                className="kb-assignee"
                title={
                  assignerLabel
                    ? `Assigned to ${assigneesLabel} by ${assignerLabel}`
                    : assigneesLabel
                }
              >
                <span className="kb-assignee-avatar">{avatarLabel}</span>
                <span className="kb-assignee-name">{assigneesLabel}</span>
              </div>
            );
          })()}

          <div className="kb-footer-right">
            <button
              type="button"
              className="tm-card-icon-btn"
              onClick={() => handleOpenTaskTimeline(task)}
              aria-label={`Timeline for ${task.taskCode}`}
              title="Overview & Timeline"
            >
              <Clock size={14} strokeWidth={1.85} aria-hidden="true" />
            </button>

            {task.status === 'Complete' ? (
              <button
                type="button"
                className="kb-advance-btn is-view-iir"
                onClick={() => handleOpenTaskIir(task)}
                title={`View completed Inspection Report (${reportShort})`}
              >
                <FileCheck2 size={12} strokeWidth={1.85} aria-hidden="true" />
                <span>View {reportShort}</span>
              </button>
            ) : canAccept ? (
              <button
                type="button"
                className="kb-advance-btn is-accept"
                onClick={() => onAccept?.(task)}
                title="Accept task to begin QC and lock deletion"
              >
                <Check size={12} strokeWidth={2.2} aria-hidden="true" />
                <span>Accept</span>
              </button>
            ) : !accepted && isAssigner ? (
              <span
                className="kb-locked-pill is-pending"
                title={`Waiting for ${task.assignedTo || 'assignee'} to accept.`}
              >
                <span>Pending Accept</span>
              </span>
            ) : canWork ? (
              <button
                type="button"
                className="kb-advance-btn"
                onClick={() => handleOpenTaskIir(task)}
                title={
                  task.status === 'Review'
                    ? `Open Approver Review for ${reportShort}`
                    : `Open QC Workspace to Complete ${reportShort}`
                }
              >
                <span>
                  {task.status === 'Review'
                    ? `Review ${reportShort} →`
                    : `Complete ${reportShort} →`}
                </span>
              </button>
            ) : task.status === 'Review' ? (
              <button
                type="button"
                className="kb-locked-pill is-pending kb-review-view-btn"
                onClick={() => handleOpenTaskIir(task)}
                title={`Submitted for review — click to view ${reportShort}`}
              >
                <span>View Review</span>
              </button>
            ) : (
              isRestricted && (
                <span
                  className="kb-locked-pill"
                  title={
                    accepted
                      ? `Accepted by ${task.acceptedByName || task.acceptedBy}. Only that person can complete this inspection`
                      : `Only ${task.assignedTo || 'the assigned person'} can complete this inspection`
                  }
                >
                  <Lock size={11} strokeWidth={1.85} aria-hidden="true" />
                  <span>Assigned only</span>
                </span>
              )
            )}
          </div>
        </div>
      </article>
    );
  }

  return (
    <section className="kb-shell" aria-label="Task Manager">
      <div className="tm-sticky-header">
        <div className="kb-header-bar">
        <div className="kb-brand-title">
          <span className="kb-brand-square" aria-hidden="true">
            <TaskLogoMark />
          </span>
          <div className="tm-header-copy">
            <div className="tm-header-title-row">
              <h1>Task Manager</h1>
              <span className="tm-header-count-pill" title={`${visibleItems.length} visible tasks`}>
                {visibleItems.length}
              </span>
              {(loading || syncing || isFilterSyncing) && (
                <SyncStatusBadge
                  label={isFilterSyncing ? 'Syncing filtered...' : 'Syncing...'}
                />
              )}
            </div>
            <p className="tm-header-subtitle">
              {isQcInspectorOnly
                ? 'View, accept, and execute your assigned quality inspection tasks.'
                : 'Assign, track, and execute IIR, FIR, and VIR quality inspections across stages.'}
            </p>
          </div>
        </div>

        <div className="kb-header-right">
          <div className="kb-search-box">
            <span className="kb-search-icon" aria-hidden="true">
              <Search size={15} strokeWidth={1.75} />
            </span>
            <input
              type="search"
              autoComplete="off"
              aria-label="Search tasks"
              placeholder="Search task, IIR/FIR/VIR, part..."
              value={search}
              disabled={loading}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          {loading && teamAvatars.length === 0 ? (
            <div className="kb-avatar-stack" aria-hidden="true">
              <span className="skeleton-block skeleton-circle-sm" />
              <span className="skeleton-block skeleton-circle-sm" />
              <span className="skeleton-block skeleton-circle-sm" />
            </div>
          ) : (
            teamAvatars.length > 0 && (
              <div className="kb-avatar-stack" aria-label="Quality team">
                {teamAvatars.map((member) => (
                  <span key={member.id} className="kb-stack-avatar" title={member.name}>
                    {member.picture ? (
                      <img src={member.picture} alt={member.name} referrerPolicy="no-referrer" />
                    ) : (
                      getInitials(member.name)
                    )}
                  </span>
                ))}
                {extraTeamCount > 0 && (
                  <span className="kb-stack-more">+{extraTeamCount}</span>
                )}
              </div>
            )
          )}

          {isAdmin && typeof onForceDeleteMany === 'function' && items.length > 0 && (
            <button
              type="button"
              className={`btn tm-btn-icon ${bulkDeleteMode ? 'btn-danger-solid' : 'btn-ghost'}`}
              disabled={loading}
              title="Administration only: select multiple tasks to force delete"
              onClick={() => {
                setBulkDeleteMode((prev) => {
                  const next = !prev;
                  if (!next) setSelectedTaskIds([]);
                  return next;
                });
              }}
            >
              <Trash2 size={14} strokeWidth={1.85} aria-hidden="true" />
              <span>{bulkDeleteMode ? 'Close Selection' : 'Force Delete'}</span>
            </button>
          )}

          {canCreate && (
            <button
              type="button"
              className="btn-kb-new"
              disabled={loading}
              onClick={() => openCreateModal(selectedCategory)}
            >
              <Plus size={15} strokeWidth={2} aria-hidden="true" />
              <span>New Task</span>
            </button>
          )}
        </div>
      </div>

      {isAdmin && bulkDeleteMode && !loading && filtered.length > 0 && (() => {
        const filteredIds = filtered.map((t) => t._id);
        const selectedSet = new Set(selectedTaskIds);
        const allFilteredSelected =
          filteredIds.length > 0 && filteredIds.every((id) => selectedSet.has(id));
        return (
          <div className="kb-bulk-bar" role="region" aria-label="Admin Force Delete Tasks">
            <div className="kb-bulk-left">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => {
                  if (allFilteredSelected) {
                    setSelectedTaskIds((prev) => prev.filter((id) => !filteredIds.includes(id)));
                  } else {
                    setSelectedTaskIds((prev) => Array.from(new Set([...prev, ...filteredIds])));
                  }
                }}
              >
                {allFilteredSelected
                  ? 'Deselect All Visible'
                  : `Select All Visible (${filtered.length})`}
              </button>
              <span className="kb-bulk-count">
                <strong>{selectedTaskIds.length}</strong> selected · removes accepted/completed
                tasks &amp; linked NCRs
              </span>
            </div>
            <div className="kb-bulk-actions">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => {
                  setSelectedTaskIds([]);
                  setBulkDeleteMode(false);
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-danger-solid tm-btn-icon"
                disabled={selectedTaskIds.length === 0}
                onClick={() =>
                  onForceDeleteMany?.(selectedTaskIds, () => {
                    setSelectedTaskIds([]);
                    setBulkDeleteMode(false);
                  })
                }
              >
                <Trash2 size={14} strokeWidth={1.9} aria-hidden="true" />
                <span>Force Delete ({selectedTaskIds.length})</span>
              </button>
            </div>
          </div>
        );
      })()}

      {/* Simple SaaS Task Manager Toolbar: Underline Stage Tabs + Filter + Sort By + View By */}
      <div className="tm-filter-bar" role="region" aria-label="Task Manager filters and view options">
        <div className="tm-simple-toolbar">
          <SlidingTabList
            activeKey={statusFilter}
            className="tm-view-tabs-bar tm-stage-underline-tabs"
            ariaLabel="Filter tasks by workflow stage"
          >
            {['All', ...TASK_STAGES].map((st) => {
              const active = statusFilter === st;
              const colMeta = KANBAN_COLUMNS.find((c) => c.id === st);
              return (
                <button
                  key={st}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  className={`tm-view-tab ${active ? 'is-active' : ''}`}
                  onClick={() => {
                    setStatusFilter(st);
                    triggerRealtimeFilterSync();
                  }}
                >
                  {colMeta && <span className={`kb-dot ${colMeta.dotClass}`} aria-hidden="true" />}
                  <span>{colMeta ? colMeta.label : 'All'}</span>
                  <span className="tm-stage-count">{statusCounts[st] ?? 0}</span>
                </button>
              );
            })}
          </SlidingTabList>

          <div className="tm-simple-controls">
            <button
              type="button"
              className={`tm-filter-trigger ${filterModalOpen ? 'is-open' : ''} ${
                activePopoverFilterCount > 0 ? 'has-active' : ''
              }`}
              aria-haspopup="dialog"
              aria-expanded={filterModalOpen}
              onClick={openFilterModal}
            >
              <SlidersHorizontal size={14} strokeWidth={1.85} aria-hidden="true" />
              <span>Filter</span>
              {activePopoverFilterCount > 0 && (
                <span className="tm-filter-badge">{activePopoverFilterCount}</span>
              )}
            </button>

            <div className="tm-sort-select">
              <CustomSelect
                ariaLabel="Sort tasks by"
                value={sortBy}
                searchable={false}
                triggerPrefix="Sort By:"
                menuClassName="tm-compact-select-menu"
                options={[
                  { value: 'recent', label: 'Last Accessed' },
                  { value: 'newest', label: 'Newest Created' },
                  { value: 'oldest', label: 'Oldest Created' },
                  { value: 'updated', label: 'Recently Updated' },
                  { value: 'priority', label: 'Priority (High → Low)' },
                  { value: 'status', label: 'Workflow Stage' },
                  { value: 'code', label: 'Task Code (A → Z)' },
                ]}
                onChange={(val) => {
                  setSortBy(val || 'recent');
                  triggerRealtimeFilterSync();
                }}
              />
            </div>

            <div className="tm-view-select">
              <CustomSelect
                ariaLabel="View tasks by"
                value={viewMode}
                searchable={false}
                triggerPrefix="View By:"
                menuClassName="tm-compact-select-menu"
                options={[
                  { value: 'grid', label: 'Cards' },
                  { value: 'table', label: 'Table' },
                  { value: 'board', label: 'Board' },
                  { value: 'calendar', label: 'Calendar' },
                  { value: 'timeline', label: 'Timeline' },
                ]}
                onChange={(val) => {
                  handleChangeViewMode(val || 'grid');
                }}
              />
            </div>
          </div>
        </div>

        {(activePopoverFilterCount > 0 || search.trim().length > 0) && (
          <div className="tm-active-chips">
            <span className="tm-filter-result-count">
              Showing <strong>{filtered.length}</strong> task{filtered.length === 1 ? '' : 's'}
            </span>
            {categoryFilter !== 'All' && (
              <button
                type="button"
                className="tm-active-chip"
                onClick={() => {
                  setCategoryFilter('All');
                  triggerRealtimeFilterSync();
                }}
              >
                <span>Category: {categoryFilter}</span>
                <X size={12} aria-hidden="true" />
              </button>
            )}
            {priorityFilter !== 'All' && (
              <button
                type="button"
                className="tm-active-chip"
                onClick={() => {
                  setPriorityFilter('All');
                  triggerRealtimeFilterSync();
                }}
              >
                <span>Priority: {priorityFilter}</span>
                <X size={12} aria-hidden="true" />
              </button>
            )}
            {isQcInspectorOnly && assignmentScope !== 'All' && (
              <button
                type="button"
                className="tm-active-chip"
                onClick={() => {
                  setAssignmentScope('All');
                  triggerRealtimeFilterSync();
                }}
              >
                <span>{assignmentScope}</span>
                <X size={12} aria-hidden="true" />
              </button>
            )}
            {!isQcInspectorOnly && assigneeFilter !== 'All' && assigneeFilter !== 'All Assignees' && (
              <button
                type="button"
                className="tm-active-chip"
                onClick={() => {
                  setAssigneeFilter('All');
                  triggerRealtimeFilterSync();
                }}
              >
                <span>Assignee: {assigneeFilter}</span>
                <X size={12} aria-hidden="true" />
              </button>
            )}
            {dateFilter !== 'All' && (
              <button
                type="button"
                className="tm-active-chip"
                onClick={() => {
                  setDateFilter('All');
                  setDateFrom('');
                  setDateTo('');
                  triggerRealtimeFilterSync();
                }}
              >
                <span>
                  Date:{' '}
                  {dateFilter === 'Custom'
                    ? dateFrom && dateTo
                      ? `${dateFrom} → ${dateTo}`
                      : dateFrom
                        ? `From ${dateFrom}`
                        : dateTo
                          ? `Until ${dateTo}`
                          : 'Custom Range'
                    : dateFilter}
                </span>
                <X size={12} aria-hidden="true" />
              </button>
            )}
            {search.trim().length > 0 && (
              <button
                type="button"
                className="tm-active-chip"
                onClick={() => {
                  setSearch('');
                  triggerRealtimeFilterSync();
                }}
              >
                <span>Search: “{search.trim()}”</span>
                <X size={12} aria-hidden="true" />
              </button>
            )}
            {hasActiveFilters && (
              <button
                type="button"
                className="tm-filter-clear-link"
                onClick={resetAllFilters}
              >
                <RotateCcw size={12} strokeWidth={1.85} aria-hidden="true" />
                <span>Reset all</span>
              </button>
            )}
          </div>
        )}
        </div>
      </div>

      {/* Task Views: Table / Cards / Board */}
      {loading || isFilterSyncing ? (
        <TasksSkeletonGrid count={6} />
      ) : filtered.length === 0 ? (
        <div className="empty-state">
          <span>
            {hasActiveFilters
              ? 'No tasks match your current filters.'
              : 'No tasks created yet. Click + New Task to create one.'}
          </span>
          {hasActiveFilters && (
            <button type="button" className="btn btn-ghost" onClick={resetAllFilters}>
              Clear filters
            </button>
          )}
        </div>
      ) : viewMode === 'board' ? (
        <div className="tm-kanban-board section-transition">
          {KANBAN_COLUMNS.map((col) => {
            const colTasks = filtered.filter((t) => (t.status || 'To Do') === col.id);
            return (
              <div key={col.id} className="tm-kanban-col">
                <div className={`tm-kanban-col-head ${col.headClass}`}>
                  <span className="tm-kanban-col-title">
                    <span className={`kb-dot ${col.dotClass}`} aria-hidden="true" />
                    <span>{col.label}</span>
                  </span>
                  <span className="iir-count-tag">{colTasks.length}</span>
                </div>
                <div className="tm-kanban-col-body">
                  {colTasks.length === 0 ? (
                    <div className="tm-kanban-empty">No {col.label.toLowerCase()} tasks</div>
                  ) : (
                    colTasks.map(renderTaskCard)
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : viewMode === 'table' ? (
        <>
          <div className="tm-table-wrap section-transition">
            <table className="tm-table" aria-label="Tasks table">
              <thead>
                <tr>
                  {isAdmin && bulkDeleteMode && <th style={{ width: 36 }} aria-label="Select" />}
                  <th>Task &amp; Ref</th>
                  <th>Title &amp; Category</th>
                  <th>Lot / Part Details</th>
                  <th>Assignee</th>
                  <th>Priority</th>
                  <th>Stage</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>{paginatedTasks.map(renderTaskTableRow)}</tbody>
            </table>
          </div>
        </>
      ) : viewMode === 'calendar' ? (
        (() => {
          const { year, month } = calendarMonth;
          const firstDay = new Date(year, month, 1).getDay();
          const daysInMonth = new Date(year, month + 1, 0).getDate();
          const monthLabel = new Date(year, month, 1).toLocaleDateString('en-US', {
            month: 'long',
            year: 'numeric',
          });
          const todayKey = new Date().toISOString().slice(0, 10);
          const tasksByDay = new Map();
          filtered.forEach((task) => {
            const rawDate = task.dueDate || task.createdAt;
            if (!rawDate) return;
            const d = new Date(rawDate);
            if (Number.isNaN(d.getTime())) return;
            const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
              d.getDate()
            ).padStart(2, '0')}`;
            const list = tasksByDay.get(key) || [];
            list.push(task);
            tasksByDay.set(key, list);
          });
          const cells = [];
          for (let i = 0; i < firstDay; i += 1) cells.push(null);
          for (let day = 1; day <= daysInMonth; day += 1) cells.push(day);

          return (
            <div className="tm-calendar-wrap section-transition">
              <div className="tm-calendar-head">
                <h3>{monthLabel}</h3>
                <div className="tm-calendar-nav">
                  <button
                    type="button"
                    className="btn btn-ghost tm-cal-nav-btn"
                    aria-label="Previous month"
                    onClick={() =>
                      setCalendarMonth((prev) =>
                        prev.month === 0
                          ? { year: prev.year - 1, month: 11 }
                          : { year: prev.year, month: prev.month - 1 }
                      )
                    }
                  >
                    <ChevronLeft size={15} />
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost tm-cal-today-btn"
                    onClick={() => {
                      const now = new Date();
                      setCalendarMonth({ year: now.getFullYear(), month: now.getMonth() });
                    }}
                  >
                    Today
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost tm-cal-nav-btn"
                    aria-label="Next month"
                    onClick={() =>
                      setCalendarMonth((prev) =>
                        prev.month === 11
                          ? { year: prev.year + 1, month: 0 }
                          : { year: prev.year, month: prev.month + 1 }
                      )
                    }
                  >
                    <ChevronRight size={15} />
                  </button>
                </div>
              </div>

              <div className="tm-calendar-grid">
                {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((dName) => (
                  <div key={dName} className="tm-calendar-weekday">
                    {dName}
                  </div>
                ))}
                {cells.map((day, idx) => {
                  if (!day) {
                    return <div key={`empty-${idx}`} className="tm-calendar-cell is-empty" />;
                  }
                  const key = `${year}-${String(month + 1).padStart(2, '0')}-${String(
                    day
                  ).padStart(2, '0')}`;
                  const dayTasks = tasksByDay.get(key) || [];
                  const isToday = key === todayKey;
                  return (
                    <div
                      key={key}
                      className={`tm-calendar-cell ${isToday ? 'is-today' : ''}`}
                    >
                      <span className="tm-calendar-day-num">{day}</span>
                      <div className="tm-calendar-items">
                        {dayTasks.slice(0, 3).map((t) => {
                          const colMeta =
                            KANBAN_COLUMNS.find((c) => c.id === t.status) || KANBAN_COLUMNS[0];
                          return (
                            <button
                              key={t._id}
                              type="button"
                              className={`tm-calendar-chip ${colMeta.countClass}`}
                              onClick={() => handleOpenTaskIir(t)}
                              title={`${t.iirNumber || t.taskCode} — ${t.title}`}
                            >
                              <span className={`kb-col-dot ${colMeta.dotClass}`} />
                              <span>{t.title}</span>
                            </button>
                          );
                        })}
                        {dayTasks.length > 3 && (
                          <span className="tm-calendar-more">+{dayTasks.length - 3} more</span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })()
      ) : viewMode === 'timeline' ? (
        <div className="tm-timeline-list section-transition">
          {paginatedTasks.map((task) => {
            const colMeta = KANBAN_COLUMNS.find((c) => c.id === task.status) || KANBAN_COLUMNS[0];
            const overview = getTaskOverview(task, ncrByTaskId.get(task._id) || null);
            const dateStr = task.dueDate
              ? `Due ${new Date(task.dueDate).toLocaleDateString('en-IN', {
                  day: '2-digit',
                  month: 'short',
                })}`
              : task.createdAt
                ? new Date(task.createdAt).toLocaleDateString('en-IN', {
                    day: '2-digit',
                    month: 'short',
                    year: 'numeric',
                  })
                : '—';
            return (
              <div key={task._id} className="tm-timeline-item">
                <div className="tm-timeline-date">{dateStr}</div>
                <div className="tm-timeline-rail" aria-hidden="true">
                  <span className={`kb-col-dot ${colMeta.dotClass}`} />
                </div>
                <div className="tm-timeline-card">
                  <div className="tm-timeline-card-top">
                    <div className="tm-timeline-titles">
                      {task.iirNumber && <span className="tm-iir-badge">{task.iirNumber}</span>}
                      <strong>{task.title}</strong>
                      <span className="tm-timeline-cat">{getCategoryDisplayLabel(task.category)}</span>
                    </div>
                    <span className={`kb-status-pill ${colMeta.countClass}`}>{task.status}</span>
                  </div>
                  <div className="tm-timeline-card-meta">
                    <span className={`tm-card-next-note is-${overview.tone}`}>{overview.label}</span>
                    <div className="tm-timeline-actions">
                      <button
                        type="button"
                        className="btn btn-ghost tm-timeline-btn"
                        onClick={() => handleOpenTaskTimeline(task)}
                      >
                        <Clock size={13} />
                        <span>Lifecycle</span>
                      </button>
                      <button
                        type="button"
                        className="kb-advance-btn is-view-iir"
                        onClick={() => handleOpenTaskIir(task)}
                      >
                        <span>Open</span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <>
          <div className="kb-cards-grid section-transition">
            {paginatedTasks.map(renderTaskCard)}
          </div>
        </>
      )}

      {!loading &&
        !isFilterSyncing &&
        viewMode !== 'board' &&
        viewMode !== 'calendar' &&
        filtered.length > PAGE_SIZE && (
        <nav className="tm-pagination-bar" aria-label="Task pagination">
          <span className="tm-pagination-info">
            Showing{' '}
            <strong>
              {(safePage - 1) * PAGE_SIZE + 1}–{Math.min(safePage * PAGE_SIZE, filtered.length)}
            </strong>{' '}
            of <strong>{filtered.length}</strong> tasks
          </span>

          <div className="tm-pagination-btns">
            <button
              type="button"
              className="btn btn-ghost tm-page-nav-btn"
              disabled={safePage <= 1}
              onClick={() => goToPage(safePage - 1)}
            >
              <ArrowLeft size={14} strokeWidth={1.85} aria-hidden="true" />
              <span>Previous</span>
            </button>

            <div className="tm-page-numbers" role="group" aria-label="Pages">
              {pageNumbers.map((item) =>
                typeof item === 'string' ? (
                  <span key={item} className="tm-page-ellipsis" aria-hidden="true">
                    …
                  </span>
                ) : (
                  <button
                    key={item}
                    type="button"
                    aria-current={item === safePage ? 'page' : undefined}
                    className={`tm-page-num ${item === safePage ? 'is-active' : ''}`}
                    onClick={() => goToPage(item)}
                  >
                    {item}
                  </button>
                )
              )}
            </div>

            <button
              type="button"
              className="btn btn-ghost tm-page-nav-btn"
              disabled={safePage >= totalPages}
              onClick={() => goToPage(safePage + 1)}
            >
              <span>Next</span>
              <ArrowRight size={14} strokeWidth={1.85} aria-hidden="true" />
            </button>
          </div>
        </nav>
      )}

      {/* Filter Modal */}
      <Modal
        open={filterModalOpen}
        label="Filter Tasks"
        cardClassName="tm-filter-modal-card"
        onClose={() => setFilterModalOpen(false)}
      >
        <div className="tm-filter-modal-head">
          <div className="tm-filter-modal-title-wrap">
            <span className="tm-filter-modal-icon" aria-hidden="true">
              <SlidersHorizontal size={16} strokeWidth={2} />
            </span>
            <div>
              <h3>Filter Tasks</h3>
              <p className="tm-filter-modal-sub">
                Narrow down tasks by category, priority, date range, or assignee.
              </p>
            </div>
          </div>
          <button
            type="button"
            className="tm-filter-close-btn"
            aria-label="Close filter modal"
            onClick={() => setFilterModalOpen(false)}
          >
            <X size={16} strokeWidth={2} aria-hidden="true" />
          </button>
        </div>

        <div className="tm-filter-modal-body">
          <div className="tm-filter-section">
            <span className="tm-filter-section-label">Inspection Category</span>
            <div className="tm-filter-pills" role="group" aria-label="Inspection Category">
              <button
                type="button"
                className={`tm-filter-pill ${draftCategory === 'All' ? 'is-active' : ''}`}
                onClick={() => setDraftCategory('All')}
              >
                <span>All Categories</span>
                <span className="tm-filter-pill-count">{categoryCounts.All ?? 0}</span>
              </button>
              {categoryFilterChoices.map((cat) => (
                <button
                  key={cat.value}
                  type="button"
                  className={`tm-filter-pill ${draftCategory === cat.value ? 'is-active' : ''}`}
                  onClick={() => setDraftCategory(cat.value)}
                >
                  <span>{cat.label}</span>
                  <span className="tm-filter-pill-count">{categoryCounts[cat.value] ?? 0}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="tm-filter-section">
            <span className="tm-filter-section-label">Priority</span>
            <div className="tm-priority-segment" role="group" aria-label="Priority">
              {[
                { value: 'All', label: 'All Priorities', dot: null },
                { value: 'High', label: 'High', dot: 'is-high' },
                { value: 'Medium', label: 'Medium', dot: 'is-medium' },
                { value: 'Low', label: 'Low', dot: 'is-low' },
              ].map((p) => (
                <button
                  key={p.value}
                  type="button"
                  className={`tm-priority-seg-btn ${draftPriority === p.value ? 'is-active' : ''}`}
                  onClick={() => setDraftPriority(p.value)}
                >
                  {p.dot && <span className={`tm-priority-dot ${p.dot}`} aria-hidden="true" />}
                  <span>{p.label}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="tm-filter-section">
            <span className="tm-filter-section-label">Date Range</span>
            <div className="tm-filter-pills" role="group" aria-label="Date Range Presets">
              {[
                { value: 'All', label: 'All Dates' },
                { value: 'Today', label: 'Today' },
                { value: 'Yesterday', label: 'Yesterday' },
                { value: 'Last 7 Days', label: 'Last 7 Days' },
                { value: 'This Month', label: 'This Month' },
                { value: 'Custom', label: 'Custom Range' },
              ].map((d) => (
                <button
                  key={d.value}
                  type="button"
                  className={`tm-filter-pill ${draftDate === d.value ? 'is-active' : ''}`}
                  onClick={() => handleSelectDraftDatePreset(d.value)}
                >
                  {d.label}
                </button>
              ))}
            </div>
            <div className="tm-date-range-inputs">
              <div className="tm-filter-field">
                <span>From Date</span>
                <input
                  type="date"
                  aria-label="Filter from date"
                  className="tm-filter-date-input"
                  value={draftDateFrom}
                  max={draftDateTo || undefined}
                  onChange={(e) => {
                    setDraftDate('Custom');
                    setDraftDateFrom(e.target.value);
                  }}
                />
              </div>
              <div className="tm-filter-field">
                <span>To Date</span>
                <input
                  type="date"
                  aria-label="Filter to date"
                  className="tm-filter-date-input"
                  value={draftDateTo}
                  min={draftDateFrom || undefined}
                  onChange={(e) => {
                    setDraftDate('Custom');
                    setDraftDateTo(e.target.value);
                  }}
                />
              </div>
            </div>
          </div>

          <div className="tm-filter-section">
            {isQcInspectorOnly ? (
              <div className="tm-filter-field">
                <span>Assignment Scope</span>
                <CustomSelect
                  ariaLabel="Filter by assignment"
                  value={draftAssignmentScope}
                  options={[
                    { value: 'All', label: 'My Tasks & Unassigned' },
                    { value: 'Assigned to Me', label: 'Assigned to Me' },
                    { value: 'Unassigned', label: 'Unassigned' },
                  ]}
                  onChange={(val) => setDraftAssignmentScope(val || 'All')}
                />
              </div>
            ) : (
              <div className="tm-filter-field">
                <span>Assignee</span>
                <CustomSelect
                  ariaLabel="Filter by assignee"
                  value={draftAssignee === 'All' ? 'All Assignees' : draftAssignee}
                  options={assigneeFilterOptions}
                  inlineSearch
                  onChange={(val) =>
                    setDraftAssignee(!val || val === 'All Assignees' ? 'All' : val)
                  }
                />
              </div>
            )}
          </div>
        </div>

        <div className="tm-filter-modal-foot">
          <div className="tm-filter-modal-foot-left">
            <span className="tm-filter-result-count">
              <strong>{draftMatchCount}</strong> matching task
              {draftMatchCount === 1 ? '' : 's'}
            </span>
            <button
              type="button"
              className="tm-filter-clear-link"
              onClick={resetDraftFilters}
            >
              <RotateCcw size={12} strokeWidth={1.85} aria-hidden="true" />
              <span>Reset all</span>
            </button>
          </div>
          <div className="tm-filter-modal-foot-actions">
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => setFilterModalOpen(false)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="btn-kb-new"
              onClick={applyFilterModal}
            >
              Apply Filters
            </button>
          </div>
        </div>
      </Modal>

      {/* 3-Step Category, Sub-category & Task Creation Modal Flow */}
      <Modal
        open={modalOpen}
        label={editingTask ? `Edit ${editingTask.taskCode}` : 'Create Inspection Task'}
        cardClassName={
          modalStep === 'form'
            ? 'modal-card-wide tm-modal-card'
            : 'modal-card-wide tm-modal-landscape'
        }
        onClose={() => {
          setEditingTask(null);
          setModalOpen(false);
        }}
      >
        <div key={modalStep} className="section-transition">
          <div className="modal-header">
            <div>
              <h3>
                {modalStep === 'confirm'
                  ? 'Select Task Category'
                  : modalStep === 'subcategory'
                    ? 'Select Sub-category'
                    : editingTask
                      ? `Edit ${activeCategoryConfig.label} Task`
                      : `Create ${activeCategoryConfig.label} Task`}
              </h3>
              {editingTask ? (
                <div className="tm-modal-step-indicator">
                  <span className="is-current">Editing {editingTask.taskCode}</span>
                </div>
              ) : (
                <div className="tm-modal-step-indicator">
                  <span className={modalStep === 'confirm' ? 'is-current' : 'is-done'}>
                    {modalStep !== 'confirm' && <Check size={12} strokeWidth={2.25} aria-hidden="true" />}
                    1. Category
                  </span>
                  {activeCategoryConfig.subCategories.length > 0 && (
                    <>
                      <ChevronRight size={13} strokeWidth={1.75} aria-hidden="true" />
                      <span
                        className={
                          modalStep === 'subcategory'
                            ? 'is-current'
                            : modalStep === 'form'
                              ? 'is-done'
                              : ''
                        }
                      >
                        {modalStep === 'form' && <Check size={12} strokeWidth={2.25} aria-hidden="true" />}
                        2. Sub-category
                      </span>
                    </>
                  )}
                  <ChevronRight size={13} strokeWidth={1.75} aria-hidden="true" />
                  <span className={modalStep === 'form' ? 'is-current' : ''}>
                    {activeCategoryConfig.subCategories.length > 0 ? '3. Task Form' : '2. Task Form'}
                  </span>
                </div>
              )}
            </div>
            <button
              type="button"
              className="modal-close-icon-btn"
              onClick={() => {
                setEditingTask(null);
                setModalOpen(false);
              }}
              aria-label="Close modal"
            >
              <X size={16} strokeWidth={1.75} />
            </button>
          </div>

          {modalError && (
            <div className="auth-error" role="alert">
              {modalError}
            </div>
          )}

          {modalStep === 'confirm' && (
            <div className="tm-confirm-step">
              <p className="panel-subtitle" style={{ marginBottom: '14px' }}>
                Choose the inspection workflow category to continue to sub-categories.
              </p>

              <div className="tm-confirm-list" role="radiogroup" aria-label="Select task category">
                {allowedTaskCategories.map((cat) => {
                  const isSelected = selectedCategory === cat.id;
                  const CatIcon = CATEGORY_ICON_MAP[cat.id] || PackageCheck;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      role="radio"
                      aria-checked={isSelected}
                      className={`tm-confirm-option ${isSelected ? 'is-selected' : ''}`}
                      onClick={() => handleSelectCategoryOption(cat.id)}
                    >
                      <div className="tm-hero-card-top">
                        <span className="tm-hero-icon-stage" aria-hidden="true">
                          <CatIcon size={28} strokeWidth={1.6} />
                        </span>
                        <span
                          className={`tm-subcat-check ${isSelected ? 'is-checked' : ''}`}
                          aria-hidden="true"
                        >
                          {isSelected && <Check size={12} strokeWidth={2.5} />}
                        </span>
                      </div>

                      <div className="tm-hero-card-body">
                        <div className="tm-category-title">{cat.label}</div>
                        <div className="tm-category-desc">{cat.subtitle}</div>
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="modal-actions-full" style={{ marginTop: '18px' }}>
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => setModalOpen(false)}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="btn btn-primary tm-btn-icon"
                  onClick={handleConfirmCategoryPath}
                >
                  <span>
                    {activeCategoryConfig.subCategories.length === 0
                      ? 'Continue to Form'
                      : 'Choose Sub-category'}
                  </span>
                  <ArrowRight size={15} strokeWidth={1.85} aria-hidden="true" />
                </button>
              </div>
            </div>
          )}

          {modalStep === 'subcategory' && (() => {
            const ActiveCatIcon = CATEGORY_ICON_MAP[activeCategoryConfig.id] || PackageCheck;
            return (
              <div className="tm-confirm-step">
                <div className="tm-selected-path-banner" style={{ marginBottom: '14px' }}>
                  <span className="tm-path-crumb">
                    <ActiveCatIcon size={15} strokeWidth={1.75} aria-hidden="true" />
                    <span>Category:</span>
                    <strong>{activeCategoryConfig.label}</strong>
                  </span>
                  <button
                    type="button"
                    className="btn-link-inline"
                    onClick={() => {
                      setModalError('');
                      setModalStep('confirm');
                    }}
                  >
                    Switch Category
                  </button>
                </div>

                <p className="panel-subtitle" style={{ marginBottom: '12px' }}>
                  Pick the specific inspection track under {activeCategoryConfig.label}.
                </p>

                <div
                  className={`tm-subcat-grid ${activeCategoryConfig.subCategories.length === 3 ? 'is-cols-3' : 'is-cols-2'
                    }`}
                  role="radiogroup"
                  aria-label="Select sub-category"
                >
                  {activeCategoryConfig.subCategories.map((sub) => {
                    const isSubSelected = activeSubCategory === sub;
                    const meta = SUBCATEGORY_META[sub] || {
                      icon: ClipboardCheck,
                      hint: 'Standard quality inspection task',
                    };
                    const SubIcon = meta.icon;
                    return (
                      <button
                        key={sub}
                        type="button"
                        role="radio"
                        aria-checked={isSubSelected}
                        className={`tm-subcat-option ${isSubSelected ? 'is-selected' : ''}`}
                        onClick={() => setSelectedSubCategory(sub)}
                      >
                        <div className="tm-hero-card-top">
                          <span className="tm-hero-icon-stage is-sub" aria-hidden="true">
                            <SubIcon size={24} strokeWidth={1.6} />
                          </span>
                          <span
                            className={`tm-subcat-check ${isSubSelected ? 'is-checked' : ''}`}
                            aria-hidden="true"
                          >
                            {isSubSelected && <Check size={12} strokeWidth={2.5} />}
                          </span>
                        </div>

                        <div className="tm-hero-card-body">
                          <div className="tm-subcat-title">{sub}</div>
                          <div className="tm-category-desc">{meta.hint}</div>
                        </div>
                      </button>
                    );
                  })}
                </div>

                <div className="modal-actions-full" style={{ marginTop: '18px' }}>
                  <button
                    type="button"
                    className="btn btn-ghost tm-btn-icon"
                    onClick={() => {
                      setModalError('');
                      setModalStep('confirm');
                    }}
                  >
                    <ArrowLeft size={15} strokeWidth={1.85} aria-hidden="true" />
                    <span>Back</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary tm-btn-icon"
                    onClick={handleConfirmSubCategoryPath}
                  >
                    <span>Continue to Form</span>
                    <ArrowRight size={15} strokeWidth={1.85} aria-hidden="true" />
                  </button>
                </div>
              </div>
            );
          })()}

          {modalStep === 'form' && (() => {
            const ActiveCatIcon = CATEGORY_ICON_MAP[activeCategoryConfig.id] || PackageCheck;
            return (
              <form
                className="modal-form-grid"
                noValidate
                autoComplete="off"
                data-enter-skip-optional="false"
                onSubmit={handleSubmit}
                onKeyDown={(e) => handleFormEnterAdvance(e, { skipOptional: false })}
              >
                <div className="tm-selected-path-banner">
                  <span className="tm-path-crumb">
                    <ActiveCatIcon size={15} strokeWidth={1.75} aria-hidden="true" />
                    <strong>{activeCategoryConfig.label}</strong>
                    {form.subCategory && (
                      <>
                        <ChevronRight size={13} strokeWidth={1.75} aria-hidden="true" />
                        <strong>{form.subCategory}</strong>
                      </>
                    )}
                  </span>
                  {!editingTask && activeCategoryConfig.subCategories.length > 0 && (
                    <button
                      type="button"
                      className="btn-link-inline"
                      onClick={() => {
                        setModalError('');
                        setModalStep('subcategory');
                      }}
                    >
                      Change Sub-category
                    </button>
                  )}
                </div>

                {activeFormConfig.showTitle && (
                  <div className="auth-field tm-col-span-2">
                    <label htmlFor="modal-task-title">
                      Task Title
                      <span className="tm-required-star" aria-hidden="true"> *</span>
                    </label>
                    {Array.isArray(activeFormConfig.titleOptions) ? (
                      <CustomSelect
                        id="modal-task-title"
                        ariaLabel="Task Title"
                        value={form.title}
                        placeholder="Select task title"
                        options={activeFormConfig.titleOptions}
                        searchable={false}
                        advanceOnEnter
                        required
                        onChange={(nextTitle) => setForm({ ...form, title: nextTitle })}
                      />
                    ) : (
                      <input
                        id="modal-task-title"
                        type="text"
                        autoComplete="off"
                        placeholder={`e.g. ${form.subCategory} Check`}
                        value={form.title}
                        onChange={(e) => setForm({ ...form, title: e.target.value })}
                        required
                      />
                    )}
                  </div>
                )}

                {activeFormConfig.fields.map((field) => (
                  <div key={field.key} className="auth-field">
                    <label htmlFor={`detail-${field.key}`}>
                      {field.label}
                      {field.required ? (
                        <span className="tm-required-star" aria-hidden="true"> *</span>
                      ) : (
                        <span className="tm-optional-tag">(Optional)</span>
                      )}
                    </label>
                    {field.type === 'select' ? (
                      <CustomSelect
                        id={`detail-${field.key}`}
                        ariaLabel={field.label}
                        value={form.details?.[field.key] ?? field.defaultValue ?? ''}
                        options={field.options}
                        advanceOnEnter
                        required={field.required}
                        onChange={(nextVal) => updateDetailField(field.key, nextVal)}
                      />
                    ) : field.key === 'partNumber' &&
                      (() => {
                        const selectedPartKey = String(
                          form.details?.partName || form.details?.assemblyName || ''
                        )
                          .trim()
                          .toLowerCase();
                        return Boolean(
                          selectedPartKey && dbMasterRefs.partNumberByPart?.[selectedPartKey]
                        );
                      })() ? (
                      <input
                        id={`detail-${field.key}`}
                        type="text"
                        readOnly
                        disabled
                        title="Part No is locked to the selected Part Name in Masters"
                        value={
                          dbMasterRefs.partNumberByPart[
                            String(form.details?.partName || form.details?.assemblyName || '')
                              .trim()
                              .toLowerCase()
                          ] ||
                          form.details?.[field.key] ||
                          ''
                        }
                        style={{
                          backgroundColor: '#f1f5f9',
                          color: '#334155',
                          cursor: 'not-allowed',
                        }}
                      />
                    ) : SUGGESTION_FIELD_KEYS.has(field.key) ? (
                      <CustomSelect
                        id={`detail-${field.key}`}
                        ariaLabel={field.label}
                        placeholder={field.placeholder}
                        value={form.details?.[field.key] ?? ''}
                        options={fieldSuggestionsByKey[field.key] || []}
                        allowCustom={field.key === 'partNumber'}
                        inlineSearch
                        searchable
                        advanceOnEnter
                        required={field.required}
                        onChange={(nextVal) => updateDetailField(field.key, nextVal)}
                      />
                    ) : (
                      <input
                        id={`detail-${field.key}`}
                        type={field.type}
                        min={field.min}
                        autoComplete="off"
                        placeholder={field.placeholder}
                        value={form.details?.[field.key] ?? ''}
                        onChange={(e) =>
                          updateDetailField(
                            field.key,
                            field.key === 'grnNumber' ? normalizeGrnNumber(e.target.value) : e.target.value
                          )
                        }
                        required={field.required}
                      />
                    )}
                  </div>
                ))}

                {canSplitQty ? (
                  <div className="auth-field tm-col-span-2">
                    <div className="tm-assign-header">
                      <label htmlFor="modal-task-assignee">
                        {splitEnabled ? (
                          'Split Quantity Across QC Inspectors'
                        ) : (
                          <>
                            Assigned To
                            <span className="tm-optional-tag">(Optional)</span>
                          </>
                        )}
                      </label>
                      <div className="tm-assign-mode-tabs" role="group" aria-label="Assignment mode">
                        <button
                          type="button"
                          className={`tm-assign-mode-btn ${!splitEnabled ? 'is-active' : ''}`}
                          onClick={() => handleToggleSplitMode(false)}
                        >
                          Single Inspector
                        </button>
                        <button
                          type="button"
                          className={`tm-assign-mode-btn ${splitEnabled ? 'is-active' : ''}`}
                          onClick={() => handleToggleSplitMode(true)}
                        >
                          <Users size={12} strokeWidth={2} aria-hidden="true" />
                          <span>Split Qty</span>
                        </button>
                      </div>
                    </div>

                    {!splitEnabled ? (
                      users.length > 0 ? (
                        <CustomSelect
                          id="modal-task-assignee"
                          ariaLabel="Assigned To"
                          value={form.assignedToEmail}
                          placeholder="Select inspector or engineer"
                          advanceOnEnter
                          options={[
                            { value: '', label: 'Unassigned' },
                            ...inspectorSortedUsers.map((u) => ({
                              value: u.email,
                              label: u.name,
                              sublabel: u.role,
                            })),
                          ]}
                          onChange={(nextEmail) => {
                            const matched = inspectorSortedUsers.find((u) => u.email === nextEmail);
                            setForm({
                              ...form,
                              assignedTo: matched ? matched.name : '',
                              assignedToEmail: matched ? matched.email : '',
                              assignedInspectors: matched
                                ? [{ name: matched.name, email: matched.email }]
                                : [],
                            });
                          }}
                        />
                      ) : (
                        <input
                          id="modal-task-assignee"
                          type="text"
                          autoComplete="off"
                          placeholder="Inspector or Engineer name"
                          value={form.assignedTo}
                          onChange={(e) => {
                            const nextName = e.target.value;
                            setForm({
                              ...form,
                              assignedTo: nextName,
                              assignedToEmail: '',
                              assignedInspectors: nextName.trim()
                                ? [{ name: nextName.trim(), email: '' }]
                                : [],
                            });
                          }}
                        />
                      )
                    ) : (
                      <div className="tm-split-panel">
                        <div className="tm-split-toolbar">
                          <span
                            className={`iir-balance-pill ${
                              !hasValidTotalQty
                                ? 'is-warn'
                                : Math.abs(remainingSplitQty) <= 1e-6
                                  ? 'is-valid'
                                  : remainingSplitQty > 0
                                    ? 'is-warn'
                                    : 'is-fail'
                            }`}
                          >
                            {!hasValidTotalQty
                              ? `Enter ${qtyField?.label || 'Quantity'} above first`
                              : Math.abs(remainingSplitQty) <= 1e-6
                                ? `Balanced: ${allocatedSplitQty} / ${totalLotQtyNum} pcs`
                                : remainingSplitQty > 0
                                  ? `${remainingSplitQty} pcs remaining (Total ${totalLotQtyNum})`
                                  : `Exceeds total by ${Math.abs(remainingSplitQty)} pcs`}
                          </span>

                          <div className="tm-split-toolbar-actions">
                            <button
                              type="button"
                              className="btn btn-ghost tm-split-mini-btn"
                              disabled={!hasValidTotalQty}
                              onClick={handleEvenSplit}
                            >
                              Even Split
                            </button>
                            <button
                              type="button"
                              className="btn btn-ghost tm-split-mini-btn"
                              onClick={addSplitRow}
                            >
                              <Plus size={13} strokeWidth={2} aria-hidden="true" />
                              <span>Add Inspector</span>
                            </button>
                          </div>
                        </div>

                        <div className="tm-split-rows">
                          {splitRows.map((row, idx) => {
                            const selectedElsewhere = new Set(
                              splitRows
                                .filter((_, i) => i !== idx)
                                .map((r) => r.assignedToEmail)
                                .filter(Boolean)
                            );
                            const rowQtyNum = Number(row.qty || 0);
                            const sharePct =
                              hasValidTotalQty && rowQtyNum > 0
                                ? Math.round((rowQtyNum / totalLotQtyNum) * 100)
                                : 0;

                            return (
                              <div key={idx} className="tm-split-row">
                                <span className="tm-split-index">
                                  #{String(idx + 1).padStart(2, '0')}
                                </span>

                                <div className="tm-split-inspector">
                                  <CustomSelect
                                    id={`split-assignee-${idx}`}
                                    ariaLabel={`QC Inspector ${idx + 1}`}
                                    value={row.assignedToEmail}
                                    placeholder="Select QC Inspector"
                                    advanceOnEnter
                                    required
                                    options={inspectorSortedUsers
                                      .filter((u) => !selectedElsewhere.has(u.email))
                                      .map((u) => ({
                                        value: u.email,
                                        label: u.name,
                                        sublabel: u.role,
                                      }))}
                                    onChange={(nextEmail) => updateSplitRowAssignee(idx, nextEmail)}
                                  />
                                </div>

                                <div className="tm-split-qty-wrap">
                                  <input
                                    id={`split-qty-${idx}`}
                                    type="number"
                                    min="1"
                                    max={hasValidTotalQty ? totalLotQtyNum : undefined}
                                    autoComplete="off"
                                    aria-label={`Quantity for inspector ${idx + 1}`}
                                    placeholder="Qty"
                                    value={row.qty}
                                    required
                                    onFocus={(e) => e.currentTarget.select()}
                                    onChange={(e) => updateSplitRowQty(idx, e.target.value)}
                                  />
                                  {sharePct > 0 && (
                                    <span className="tm-split-pct">{sharePct}%</span>
                                  )}
                                </div>

                                <button
                                  type="button"
                                  className="iir-row-remove"
                                  disabled={splitRows.length <= 2}
                                  aria-label={`Remove split row ${idx + 1}`}
                                  title={
                                    splitRows.length <= 2
                                      ? 'Minimum 2 inspectors required for split'
                                      : 'Remove inspector'
                                  }
                                  onClick={() => removeSplitRow(idx)}
                                >
                                  <Trash2 size={14} strokeWidth={1.75} />
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                ) : activeFormConfig.multiAssign ? (
                  <div className="auth-field tm-col-span-2">
                    <label htmlFor="modal-task-assignee-multi">
                      Assigned To{activeFormConfig.assignRequired ? ' *' : ''}
                    </label>
                    {users.length > 0 ? (
                      <CustomSelect
                        id="modal-task-assignee-multi"
                        ariaLabel="Assigned To (Multiple Inspectors)"
                        multiple
                        advanceOnEnter
                        required={activeFormConfig.assignRequired}
                        dataOptional={!activeFormConfig.assignRequired}
                        value={(form.assignedInspectors || [])
                          .map((a) => a.email || a.name)
                          .filter(Boolean)}
                        placeholder="Select one or more QC inspectors"
                        searchPlaceholder="Search QC inspectors..."
                        options={inspectorSortedUsers.map((u) => ({
                          value: u.email,
                          label: u.name,
                          sublabel: u.role,
                        }))}
                        onChange={(nextEmails) => {
                          const nextInspectors = nextEmails.map((val) => {
                            const matched = inspectorSortedUsers.find((u) => u.email === val);
                            return matched
                              ? { name: matched.name, email: matched.email }
                              : { name: val, email: val };
                          });
                          setForm({
                            ...form,
                            assignedInspectors: nextInspectors,
                            assignedTo: nextInspectors.map((a) => a.name).join(', '),
                            assignedToEmail: nextInspectors[0]?.email || '',
                          });
                        }}
                      />
                    ) : (
                      <input
                        id="modal-task-assignee-multi"
                        type="text"
                        autoComplete="off"
                        placeholder="Inspector names (comma separated)"
                        value={form.assignedTo}
                        onChange={(e) => {
                          const raw = e.target.value;
                          const list = raw
                            .split(',')
                            .map((s) => s.trim())
                            .filter(Boolean)
                            .map((name) => ({ name, email: '' }));
                          setForm({
                            ...form,
                            assignedTo: raw,
                            assignedToEmail: '',
                            assignedInspectors: list,
                          });
                        }}
                        required={activeFormConfig.assignRequired}
                      />
                    )}
                  </div>
                ) : (
                  <div className="auth-field">
                    <label htmlFor="modal-task-assignee">
                      Assigned To
                      {activeFormConfig.assignRequired ? (
                        ' *'
                      ) : (
                        <span className="tm-optional-tag">(Optional)</span>
                      )}
                    </label>
                    {users.length > 0 ? (
                      <CustomSelect
                        id="modal-task-assignee"
                        ariaLabel="Assigned To"
                        required={activeFormConfig.assignRequired}
                        dataOptional={!activeFormConfig.assignRequired}
                        value={form.assignedToEmail}
                        placeholder="Select inspector or engineer"
                        advanceOnEnter
                        options={[
                          ...(activeFormConfig.assignRequired
                            ? []
                            : [{ value: '', label: 'Unassigned' }]),
                          ...inspectorSortedUsers.map((u) => ({
                            value: u.email,
                            label: u.name,
                            sublabel: u.role,
                          })),
                        ]}
                        onChange={(nextEmail) => {
                          const matched = inspectorSortedUsers.find((u) => u.email === nextEmail);
                          setForm({
                            ...form,
                            assignedTo: matched ? matched.name : '',
                            assignedToEmail: matched ? matched.email : '',
                            assignedInspectors: matched
                              ? [{ name: matched.name, email: matched.email }]
                              : [],
                          });
                        }}
                      />
                    ) : (
                      <input
                        id="modal-task-assignee"
                        type="text"
                        autoComplete="off"
                        required={activeFormConfig.assignRequired}
                        placeholder="Inspector or Engineer name"
                        value={form.assignedTo}
                        onChange={(e) => {
                          const nextName = e.target.value;
                          setForm({
                            ...form,
                            assignedTo: nextName,
                            assignedToEmail: '',
                            assignedInspectors: nextName.trim()
                              ? [{ name: nextName.trim(), email: '' }]
                              : [],
                          });
                        }}
                      />
                    )}
                  </div>
                )}

                {activeFormConfig.showDueDate && (
                  <div className="auth-field">
                    <label htmlFor="modal-task-due">
                      Due Date
                      <span className="tm-optional-tag">(Optional)</span>
                    </label>
                    <input
                      id="modal-task-due"
                      type="date"
                      autoComplete="off"
                      value={form.dueDate}
                      onChange={(e) => setForm({ ...form, dueDate: e.target.value })}
                    />
                  </div>
                )}

                {activeFormConfig.showTaskCode && (
                  <div className="auth-field">
                    <label htmlFor="modal-task-code">
                      Task Code
                      <span className="tm-optional-tag">(Optional)</span>
                    </label>
                    <input
                      id="modal-task-code"
                      type="text"
                      autoComplete="off"
                      placeholder="Auto-generated (TSK-...)"
                      value={form.taskCode}
                      onChange={(e) => setForm({ ...form, taskCode: e.target.value })}
                    />
                  </div>
                )}

                <div className="auth-field tm-col-span-2">
                  <label>Priority Level</label>
                  <div className="tm-priority-segmented" role="radiogroup" aria-label="Task priority">
                    {PRIORITIES.map((level) => {
                      const active = form.priority === level;
                      return (
                        <button
                          key={level}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          className={`tm-priority-btn ${active ? 'is-selected' : ''}`}
                          onClick={() => setForm({ ...form, priority: level })}
                        >
                          <Flag size={13} strokeWidth={1.75} aria-hidden="true" />
                          <span>{level}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {activeFormConfig.showNotes && (
                  <div className="auth-field tm-col-span-2">
                    <label htmlFor="modal-task-notes">
                      Inspection Notes / Scope
                      <span className="tm-optional-tag">(Optional)</span>
                    </label>
                    <input
                      id="modal-task-notes"
                      type="text"
                      autoComplete="off"
                      placeholder="Acceptance criteria or remarks..."
                      value={form.description}
                      onChange={(e) => setForm({ ...form, description: e.target.value })}
                    />
                  </div>
                )}

                <div className="modal-actions-full">
                  {editingTask ? (
                    <button
                      type="button"
                      className="btn btn-ghost"
                      onClick={() => {
                        setEditingTask(null);
                        setModalOpen(false);
                      }}
                    >
                      Cancel
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-ghost tm-btn-icon"
                      onClick={() => {
                        setModalError('');
                        setModalStep(
                          activeCategoryConfig.subCategories.length > 0 ? 'subcategory' : 'confirm'
                        );
                      }}
                    >
                      <ArrowLeft size={15} strokeWidth={1.85} aria-hidden="true" />
                      <span>Back</span>
                    </button>
                  )}
                  {!editingTask && (
                    <button
                      id="tm-reset-draft-btn"
                      type="button"
                      className="btn btn-ghost tm-btn-icon"
                      style={{ marginRight: 'auto' }}
                      disabled={submitting}
                      title="Clear draft and reset form fields to empty"
                      onClick={async () => {
                        const confirmed = await confirmAction({
                          title: 'Reset & Empty Task Form',
                          message: 'Clear all entered task fields and reset the form to empty?',
                          confirmLabel: 'Reset / Empty',
                          tone: 'danger',
                        });
                        if (!confirmed) return;
                        clearDraft(buildDraftKey('create_task', currentUser?.email || 'anon'));
                        setModalError('');
                        setForm(createEmptyForm(activeCategoryConfig.id, form.subCategory));
                        setSplitEnabled(false);
                        setSplitRows(createEmptySplitRows());
                      }}
                    >
                      <RotateCcw size={14} strokeWidth={1.85} aria-hidden="true" />
                      <span>Reset / Empty</span>
                    </button>
                  )}
                  <button type="submit" className="btn btn-primary tm-btn-icon" disabled={submitting}>
                    {!editingTask && <Plus size={15} strokeWidth={2} aria-hidden="true" />}
                    <span>
                      {submitting
                        ? editingTask
                          ? 'Saving Changes...'
                          : canSplitQty && splitEnabled
                            ? `Creating ${splitRows.length} Split Tasks...`
                            : 'Creating Task...'
                        : editingTask
                          ? 'Save Changes'
                          : canSplitQty && splitEnabled
                            ? `Create ${splitRows.length} Split QC Tasks`
                            : `Create ${activeCategoryConfig.label} Task`}
                    </span>
                  </button>
                </div>
              </form>
            );
          })()}
        </div>
      </Modal>

      <TaskTimelineModal
        task={timelineTask}
        linkedNcr={timelineTask ? ncrByTaskId.get(timelineTask._id) || null : null}
        onClose={() => setTimelineTaskId('')}
        onOpenIir={onOpenIir}
      />
    </section>
  );
}

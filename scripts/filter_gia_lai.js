/**
 * Bộ lọc chuẩn dành riêng cho Thủ tục Hành chính (TTHC) tỉnh Gia Lai
 * Quy tắc:
 * 1. Cấp thực hiện: Chỉ giữ TTHC có cấp thực hiện là Cấp Tỉnh hoặc Cấp Xã (hoặc cả 2 cấp).
 * 2. Phạm vi địa phương: Giữ TTHC chuẩn quốc gia do Trung ương quy định áp dụng toàn quốc 
 *    hoặc TTHC do UBND tỉnh Gia Lai ban hành (Mã H21 hoặc có tên 'Gia Lai').
 *    Loại trừ TTHC đặc thù / quy định địa phương của các tỉnh, thành phố khác.
 * 3. Loại trừ ngành dọc: Trừ các thủ tục có cơ quan thực hiện / ban hành thuộc:
 *    - Thuế (Cục Thuế, Chi cục Thuế, Tổng cục Thuế, cơ quan thuế...)
 *    - Ngân hàng (Ngân hàng Nhà nước, Chi nhánh NHNN, Ngân hàng Chính sách xã hội...)
 *    - Tòa án (Tòa án nhân dân các cấp...)
 *    - Hải quan (Cục Hải quan, Chi cục Hải quan, Tổng cục Hải quan...)
 *    - Công an (Bộ Công an, Công an tỉnh, Công an cấp xã, Phòng Cảnh sát, Quản lý XNC, PCCC...)
 */

const fs = require('fs');
const path = require('path');

function normalizeText(str) {
    if (!str) return '';
    return String(str).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

/**
 * Kiểm tra xem TTHC có thuộc thẩm quyền ban hành/đặc thù của tỉnh thành khác hay không
 */
function isOtherProvince(detail) {
    const deptCode = detail.departmentPromulgateCode || detail.departmentCode || detail.departmentPromulgateId || '';
    const deptName = detail.departmentPromulgateName || detail.departmentPromulgate || detail.executingAgencies || detail.departmentsExecuting || '';
    const isGiaLai = deptCode === 'H21' || normalizeText(deptName).includes('gia lai');

    // Nếu là của Gia Lai thì không phải tỉnh khác
    if (isGiaLai) return false;

    const promName = String(detail.departmentPromulgateName || detail.departmentPromulgate || '');
    const promNorm = normalizeText(promName);

    // Kiểm tra cơ quan ban hành có phải là chính quyền địa phương tỉnh/thành khác
    if (
        promNorm.startsWith('ubnd ') ||
        promNorm.includes('tinh ') ||
        promNorm.includes('thanh pho ') ||
        promNorm.startsWith('so ') ||
        promNorm.includes('trung tam phuc vu hanh chinh cong')
    ) {
        return true;
    }

    // Kiểm tra hình thức quy định đặc thù địa phương
    const type = detail.type || '';
    const formalityType = detail.formalityType || '';
    if (type === 'SPECIFIC' || type === 'LOCAL_REGULATION' || formalityType === 'SPECIFIC' || formalityType === 'LOCAL_REGULATION') {
        return true;
    }

    return false;
}

/**
 * Kiểm tra lý do loại trừ ngành dọc (Thuế, Ngân hàng, Tòa án, Hải quan, Công an)
 * @returns {string|null} Trả về tên nhóm loại trừ hoặc null nếu hợp lệ
 */
function checkExclusionReason(detail) {
    // 1. Kiểm tra cấp thực hiện: phải có Cấp tỉnh hoặc Cấp xã
    const isProvince = Boolean(detail.isProvince || detail.type === 'PROVINCE');
    const isWard = Boolean(detail.isWard || detail.type === 'WARD');
    if (!isProvince && !isWard) {
        return 'CẤP_KHÁC';
    }

    // 2. Kiểm tra tỉnh khác
    if (isOtherProvince(detail)) {
        return 'TỈNH_KHÁC';
    }

    // 3. Chuẩn bị chuỗi tìm kiếm cơ quan thực hiện & ban hành
    const agencyFields = [
        detail.executingAgencies,
        detail.departmentsExecuting,
        detail.agency,
        detail.co_quan_thuc_hien
    ].filter(Boolean).join(' | ');

    const prom = detail.departmentPromulgateName || detail.departmentPromulgate || '';
    const combinedRaw = (agencyFields + ' | ' + prom).toLowerCase();
    const combinedNorm = normalizeText(combinedRaw);

    // - Thuế
    if (
        combinedRaw.includes('thuế') ||
        combinedNorm.includes('cuc thue') ||
        combinedNorm.includes('chi cuc thue') ||
        combinedNorm.includes('tong cuc thue') ||
        combinedNorm.includes('co quan thue')
    ) {
        return 'THUẾ';
    }

    // - Ngân hàng
    if (combinedRaw.includes('ngân hàng') || combinedNorm.includes('ngan hang')) {
        return 'NGÂN HÀNG';
    }

    // - Tòa án (toàn án)
    if (
        combinedRaw.includes('tòa án') ||
        combinedRaw.includes('toà án') ||
        combinedNorm.includes('toa an') ||
        combinedNorm.includes('toan an')
    ) {
        return 'TÒA ÁN';
    }

    // - Hải quan
    if (combinedRaw.includes('hải quan') || combinedNorm.includes('hai quan')) {
        return 'HẢI QUAN';
    }

    // - Công an
    if (
        combinedRaw.includes('công an') || combinedNorm.includes('cong an') ||
        combinedRaw.includes('cảnh sát') || combinedNorm.includes('canh sat') ||
        combinedRaw.includes('xuất nhập cảnh') || combinedNorm.includes('xuat nhap canh') ||
        combinedRaw.includes('an ninh điều tra') || combinedNorm.includes('an ninh dieu tra') ||
        combinedRaw.includes('pccc') || combinedNorm.includes('phong chay chua chay') ||
        prom.toLowerCase().includes('bộ công an')
    ) {
        return 'CÔNG AN';
    }

    // - Cục, Vụ (Cơ quan thực hiện là Cục, Vụ thuộc Bộ/ngành Trung ương)
    // Lưu ý: Không loại trừ các cơ quan địa phương như Sở Nội vụ, Sở Ngoại vụ, Chi cục thuộc Sở, v.v.
    const withoutChiCuc = agencyFields.replace(/chi\s+cục/gi, '');
    const hasCuc = /(?:^|[\s,;\/\(\)\.-])cục(?:\s+|$)/i.test(withoutChiCuc) || /tổng\s+cục/i.test(agencyFields);

    const withoutSafeWords = agencyFields
        .replace(/[a-zà-ỹ]*nội\s+vụ/gi, '')
        .replace(/[a-zà-ỹ]*ngoại\s+vụ/gi, '')
        .replace(/[a-zà-ỹ]*dịch\s+vụ/gi, '')
        .replace(/[a-zà-ỹ]*công\s+vụ/gi, '')
        .replace(/[a-zà-ỹ]*nghĩa\s+vụ/gi, '')
        .replace(/[a-zà-ỹ]*phục\s+vụ/gi, '')
        .replace(/[a-zà-ỹ]*nhiệm\s+vụ/gi, '');

    const hasVu = /(?:^|[\s,;\/\(\)\.-])vụ(?:\s+|$)/i.test(withoutSafeWords) || /cảng\s+vụ/i.test(agencyFields);

    if (hasCuc || hasVu) {
        return 'CỤC_VỤ';
    }

    return null;
}

/**
 * Kiểm tra TTHC có đủ điều kiện áp dụng cho tỉnh Gia Lai hay không
 */
function isEligibleGiaLai(detail) {
    return checkExclusionReason(detail) === null;
}

/**
 * Lấy nhãn hiển thị cấp thực hiện
 */
function getLevelLabel(item) {
    const isProvince = Boolean(item.isProvince || item.type === 'PROVINCE');
    const isWard = Boolean(item.isWard || item.type === 'WARD');

    if (isProvince && isWard) return 'Cả Cấp tỉnh & Cấp xã';
    if (isProvince) return 'Cấp tỉnh';
    if (isWard) return 'Cấp xã';
    return item.level_label || 'Chưa xác định';
}

function isInternalProcedure(type, formalityType, name) {
    const t = String(type || '').toUpperCase();
    const ft = String(formalityType || '').toLowerCase();
    const n = String(name || '').toLowerCase();
    return t.includes('INTERNAL') || ft.includes('nội bộ') || n.includes('nội bộ');
}

function getProcedureGroup(type, formalityType, name) {
    return isInternalProcedure(type, formalityType, name) ? 'Thủ tục nội bộ' : 'Thủ tục hành chính';
}

function parseFormalityType(type) {
    if (type === 'ASSIGNED_REGULATION') return 'TTHC được luật giao quy định chi tiết';
    if (type === 'SPECIFIC') return 'TTHC Đặc thù';
    if (type === 'STANDARD') return 'TTHC Tiêu chuẩn';
    if (type === 'INTERCONNECTED') return 'TTHC liên thông';
    if (type === 'STANDARD_INTERNAL') return 'TTHC nội bộ';
    if (type === 'INTERCONNECTED_INTERNAL') return 'TTHC nội bộ liên thông';
    if (type === 'LOCAL_REGULATION') return 'Quy định địa phương';
    if (type === 'CENTRAL_REGULATION') return 'Quy định trung ương';
    return type || 'Không xác định';
}

function parseFormalityCaseLevel(detail) {
    let arr = [];
    if (detail.isWard) arr.push('Cấp xã');
    if (detail.isProvince) arr.push('Cấp tỉnh');
    if (detail.isMinistry) arr.push('Cấp Bộ');
    if (detail.isOtherAgency) arr.push('Cơ quan khác');
    return arr.length > 0 ? arr.join(', ') : 'Chưa xác định';
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function extractFormalityIdAndCode(itemOrId, fallbackCode = '') {
    let id = '';
    let code = fallbackCode || '';
    let existingUrl = '';

    if (typeof itemOrId === 'string') {
        id = itemOrId.trim();
    } else if (itemOrId && typeof itemOrId === 'object') {
        id = String(itemOrId.id || itemOrId.formalityId || '').trim();
        code = String(itemOrId.code || itemOrId.ma_tthc || itemOrId.codeNotation || fallbackCode || '').trim();
        existingUrl = String(itemOrId.url || itemOrId.url_nop_truc_tuyen || '').trim();
    }

    if (!UUID_REGEX.test(id) && existingUrl) {
        const m = existingUrl.match(/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i);
        if (m) id = m[1];
    }

    return { id, code };
}

/**
 * Tạo đường dẫn XEM CHI TIẾT TTHC chuẩn trên Cổng DVCQG:
 * https://dichvucong.gov.vn/thu-tuc-hanh-chinh/{id}
 */
function buildFormalityUrl(itemOrId, fallbackCode = '') {
    const { id, code } = extractFormalityIdAndCode(itemOrId, fallbackCode);
    if (id && (UUID_REGEX.test(id) || id !== code)) {
        return `https://dichvucong.gov.vn/thu-tuc-hanh-chinh/${id}`;
    }
    if (code) {
        return `https://dichvucong.gov.vn/tim-kiem-thu-tuc-hanh-chinh?keyword=${encodeURIComponent(code)}`;
    }
    return 'https://dichvucong.gov.vn/thu-tuc-hanh-chinh';
}

/**
 * Tạo đường dẫn NỘP HỒ SƠ TRỰC TUYẾN chuẩn trên Cổng DVCQG:
 * https://dichvucong.gov.vn/tim-kiem-thu-tuc-hanh-chinh?formalityId={id}
 */
function buildSubmitOnlineUrl(itemOrId, fallbackCode = '') {
    const { id, code } = extractFormalityIdAndCode(itemOrId, fallbackCode);
    if (id && (UUID_REGEX.test(id) || id !== code)) {
        return `https://dichvucong.gov.vn/tim-kiem-thu-tuc-hanh-chinh?formalityId=${id}`;
    }
    if (code) {
        return `https://dichvucong.gov.vn/tim-kiem-thu-tuc-hanh-chinh?keyword=${encodeURIComponent(code)}`;
    }
    return 'https://dichvucong.gov.vn/tim-kiem-thu-tuc-hanh-chinh';
}

/**
 * Chuẩn hóa giá trị boolean isNonTerritorial (Tiếp nhận phi địa giới hành chính)
 * @returns {boolean|null}
 */
function parseIsNonTerritorial(item) {
    if (!item || typeof item !== 'object') return null;
    if (typeof item.isNonTerritorial === 'boolean') return item.isNonTerritorial;
    if (typeof item.is_non_territorial === 'boolean') return item.is_non_territorial;
    const label = String(item.phi_dia_gioi || '').trim().toLowerCase();
    if (label === 'toàn quốc' || label === 'địa phương' || label.includes('phi địa giới')) return true;
    if (label === 'không' || label.includes('theo địa giới')) return false;
    return null;
}

function isSpecificProcedure(type, formalityType) {
    const t = String(type || '').toUpperCase();
    const ft = String(formalityType || '').toLowerCase();
    return t === 'SPECIFIC' || t === 'LOCAL_REGULATION' || ft.includes('đặc thù') || ft.includes('địa phương');
}

/**
 * Nhãn hiển thị Tiếp nhận phi địa giới hành chính:
 * - isNonTerritorial === true & TTHC đặc thù      -> 'Địa phương'
 * - isNonTerritorial === true & TTHC toàn quốc    -> 'Toàn quốc'
 * - isNonTerritorial === false                    -> 'Không'
 */
function getNonTerritorialLabel(valOrItem, isSpecificOverride = null) {
    let isNonTerr = null;
    let isSpecific = Boolean(isSpecificOverride);

    if (typeof valOrItem === 'boolean') {
        isNonTerr = valOrItem;
    } else if (valOrItem && typeof valOrItem === 'object') {
        isNonTerr = parseIsNonTerritorial(valOrItem);
        if (isSpecificOverride === null) {
            isSpecific = isSpecificProcedure(
                valOrItem.formalityType || valOrItem.type || valOrItem.loai_tthc,
                valOrItem.loai_tthc || valOrItem.formalityType
            );
        }
    }

    if (isNonTerr === true) return isSpecific ? 'Địa phương' : 'Toàn quốc';
    if (isNonTerr === false) return 'Không';
    return 'Chưa xác định';
}

/**
 * Hydrate isNonTerritorial từ thư mục details cục bộ khi bản ghi index/snapshot chưa có
 */
function resolveNonTerritorial(item, detailsDirs = []) {
    let isNonTerr = parseIsNonTerritorial(item);
    let isSpecific = item
        ? isSpecificProcedure(item.formalityType || item.type || item.loai_tthc, item.loai_tthc || item.formalityType)
        : false;

    if (isNonTerr === null && item && item.id && Array.isArray(detailsDirs)) {
        for (const dir of detailsDirs) {
            if (!dir) continue;
            const filePath = path.join(dir, `${item.id}.json`);
            if (fs.existsSync(filePath)) {
                try {
                    const detail = JSON.parse(fs.readFileSync(filePath, 'utf8'));
                    if (typeof detail.isNonTerritorial === 'boolean') {
                        isNonTerr = detail.isNonTerritorial;
                        isSpecific = isSpecificProcedure(detail.formalityType || detail.type, detail.formalityType);
                        break;
                    }
                } catch (e) { }
            }
        }
    }
    return {
        isNonTerritorial: isNonTerr,
        phi_dia_gioi: getNonTerritorialLabel(isNonTerr, isSpecific)
    };
}

module.exports = {
    normalizeText,
    isOtherProvince,
    checkExclusionReason,
    isEligibleGiaLai,
    getLevelLabel,
    isInternalProcedure,
    isSpecificProcedure,
    getProcedureGroup,
    parseFormalityType,
    parseFormalityCaseLevel,
    buildFormalityUrl,
    buildSubmitOnlineUrl,
    parseIsNonTerritorial,
    getNonTerritorialLabel,
    resolveNonTerritorial
};
